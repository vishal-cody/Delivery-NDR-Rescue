import { setTimeout as wait } from 'node:timers/promises';

export const paths = {
  reattempt:'reattempt', address_update:'address', prepaid:'payment-mode',
  rto:'rto', opt_out:'opt-out'
};
export class Failure extends Error {
  constructor(status, message='Transport request failed') {
    super(message);
    this.status = status;
  }
}

// Every attempt consumes budget. Polls leave headroom for customer replies.
export class Window {
  constructor(clock=Date.now, sleep=wait) {
    Object.assign(this, {clock, sleep, times:[], until:0});
  }
  async acquire(background=false) {
    const cap = background ? 20 : 29;
    for (;;) {
      const now = this.clock();
      this.times = this.times.filter(t => now - t < 60000);
      const next = this.times.length >= cap ? this.times[this.times.length-cap] + 60001 : 0;
      const delay = Math.max(next, this.until) - now;
      if (delay <= 0) {
        this.times.push(now);
        return;
      }
      await this.sleep(delay);
    }
  }
  pause(value) {
    const ms = value && Number.isFinite(Number(value)) ? Number(value)*1000 :
      (Date.parse(value) - this.clock() || 2000);
    this.until = Math.max(this.until, this.clock() + Math.max(250, ms));
  }
}

export class Transport {
  constructor(key, {request=fetch, gate=new Window(), sleep=wait}={}) {
    Object.assign(this, {key, request, gate, sleep});
    this.counts={requests:0,throttles:0,faults:0,retries:0,lastOK:null};
  }
  metrics() {
    const now=this.gate.clock();
    return {...this.counts,used:this.gate.times.filter(t=>now-t<60000).length,
      capacity:29,pausedUntil:this.gate.until>now?this.gate.until:null};
  }
  async call(path, {data, id, background=false, trace=()=>{}}={}) {
    const headers = {Authorization:'Bearer '+this.key};
    if (data) {
      if (!id) throw new Error('Missing operation key');
      headers['Idempotency-Key'] = id;
      headers['Content-Type'] = 'application/json';
    }
    const options = {headers, method:data?'POST':'GET', body:JSON.stringify(data), redirect:'error'};
    for (let n=0; n<5; n++) {
      await this.gate.acquire(background);
      this.counts.requests++;
      if (n) this.counts.retries++;
      let code = 0;
      try {
        const res = await this.request('https://d2fx6o52qv8n2b.cloudfront.net/v1'+path,
          {...options,signal:AbortSignal.timeout(8000)});
        code = res.status;
        if (res.ok) {
          const value=await res.json();
          this.counts.lastOK=Date.now();
          return value;
        }
        if (code===429) this.gate.pause(res.headers.get('retry-after'));
        else if (code<500 && code!==408) throw new Failure(code);
      } catch (err) {
        if (err instanceof Failure) throw err;
        code = 0;
      }
      if (code===429) this.counts.throttles++;
      else this.counts.faults++;
      trace((code ? 'HTTP '+code : 'Response lost') + (n<4?' · retry queued':' · retries exhausted'));
      if (n<4 && code!==429) await this.sleep(250*2**n + Math.random()*200);
    }
    throw new Failure(503,'Transport unavailable');
  }
  async *pages() {
    const seen = new Set();
    let page=1;
    while (page!=null) {
      if (!Number.isSafeInteger(page) || page<1 || seen.has(page)) throw new Failure(502);
      seen.add(page);
      const response=await this.call('/ndr?status=open&per_page=50&page='+page,{background:true});
      yield response.data;
      page=response.next_page;
    }
  }
  async lookup(awb) {
    const rows=(await this.call('/ndr?awb='+encodeURIComponent(awb)+'&status=open')).data;
    const found=rows?.find(x=>x.awb===awb);
    if (!found) throw new Failure(404,'Open NDR not found');
    return found;
  }
  async check(pin) {
    const p=await this.call('/pincodes/'+pin);
    return p.valid===true && p.serviceable===true;
  }
  read(awb,trace) {return this.call('/shipments/'+encodeURIComponent(awb),{trace});}
  write(awb,op,trace) {
    return this.call('/shipments/'+encodeURIComponent(awb)+'/'+paths[op.action],{
      data:op.payload,id:op.key,trace
    });
  }
}

export function matches({action,payload:p}, s) {
  switch(action) {
    case 'reattempt': return s.status==='REATTEMPT_SCHEDULED' &&
      s.next_attempt?.date===p.date && s.next_attempt.slot===p.slot;
    case 'address_update': return ['line1','landmark','pincode','city'].every(k=>s.address?.[k]===p[k]);
    case 'prepaid': return ['PREPAID_PENDING','PREPAID'].includes(s.payment_mode);
    case 'rto': return s.status==='RTO_CONFIRMED';
    case 'opt_out': return s.opted_out===true;
    default: return false;
  }
}

// Local simulator uses the same shipment shape. Receipts survive restarts.
export class Simulator {
  constructor(store) { this.store=store; }
  async check(pin) { return /^(110|226|302|400|411|500|560|600|641|800)\d{3}$/.test(pin); }
  snapshot(awb) { return this.store.get('sim:'+awb) || {awb,status:'NDR',timeline:[]}; }
  async read(awb) {
    const current=this.snapshot(awb);
    if (current.timeline.length && this.store.get('pause:'+awb)) {
      this.store.put('pause:'+awb,false);
      throw new Failure(503);
    }
    return current;
  }
  async write(awb,{action,key,payload},trace) {
    const s=this.snapshot(awb);
    if (s.timeline.some(t=>t.key===key)) return s;
    switch(action) {
      case 'reattempt': s.status='REATTEMPT_SCHEDULED'; s.next_attempt=payload; break;
      case 'address_update': s.address=payload; break;
      case 'prepaid': s.payment_mode='PREPAID_PENDING'; break;
      case 'rto': s.status='RTO_CONFIRMED'; break;
      case 'opt_out': s.opted_out=true; break;
      default: throw new Failure(400);
    }
    s.timeline.push({event:action,key});
    this.store.put('sim:'+awb,s);
    if (this.store.get('drop:'+awb)) {
      this.store.put('drop:'+awb,false);
      trace('Simulated response lost · retry with same key');
      return this.write(awb,{action,key,payload},trace);
    }
    return s;
  }
}
