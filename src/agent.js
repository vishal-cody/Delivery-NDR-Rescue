import { randomUUID } from 'node:crypto';
import { Policies } from './policies.js';
import { Failure, matches, Simulator, Transport } from './tms.js';
import { say, languages } from './words.js';
import * as n from './understand.js';
import {VoiceReminders} from './voice.js';
import { Interpreter } from './interpret.js';
import {paymentState,checkoutLine,cancelPending,capturePreference,continueBooking} from './payments.js';
import {observe} from './copilot.js';
import {suggest} from './assist.js';

export const reasons=['CUSTOMER_NOT_REACHABLE','ADDRESS_ISSUE','CUSTOMER_REFUSED','COD_NOT_READY','FUTURE_DELIVERY_REQUESTED'];
const minutes=60000;
const closed=new Set(['resolved','closed','stopped']);
const addressKeys=['line1','landmark','pincode'];
const languageCode={hing:'hinglish',hi:'hi',en:'en',hinglish:'hinglish',ta:'ta'};
function opening(c,policy) {
  let key=c.reason;
  const payment=paymentState(c,policy);
  if (key==='COD_NOT_READY' && !policy.actions.includes('prepaid')) key='when';
  if (key==='ADDRESS_ISSUE' && !policy.actions.includes('address_update')) key='when';
  const blocked=(key==='CUSTOMER_REFUSED'&&!policy.actions.includes('rto')) ||
    (!policy.actions.includes('reattempt') && !['ADDRESS_ISSUE'].includes(key));
  if (blocked) key='restricted';
  return [policy.tone==='warm'?say(c,'hello'):'',say(c,'intro'),
    payment.locked&&!['ADDRESS_ISSUE','CUSTOMER_REFUSED','restricted'].includes(key)?say(c,'missed'):say(c,key),
    !payment.locked&&['CUSTOMER_NOT_REACHABLE','FUTURE_DELIVERY_REQUESTED','when'].includes(key)?say(c,'slots'):'',
    payment.locked||payment.recommended?checkoutLine(c,payment):'',
    c.unknown?policy.languages.map(lang=>({en:'English',hi:'हिन्दी',hinglish:'Hinglish',ta:'தமிழ்'})[lang]).join(' · '):''].filter(Boolean).join(' ');
}

export class Desk {
  constructor(store,{now=Date.now,makeClient=key=>new Transport(key),reminder=60,escalate=60,ai=new Interpreter()}={}) {
    Object.assign(this,{store,now,makeClient,reminder,escalate,ai});
    this.policies=new Policies(store);
    this.voice=new VoiceReminders(this);
    this.cases=new Map();
    this.lookups=new Map();
    this.clients=new Map([['demo',new Simulator(store)]]);
    this.index=new Map();
    this.queue=new Map();
    for (const c of store.all()) this.indexCase(c);
  }
  rules(c) {return this.policies.get(c.tenant,c.brand);}
  payment(c) {return paymentState(c,this.rules(c));}
  async setPolicy(tenant,brand,rule) {
    if (!Object.hasOwn(this.policies.list(tenant,[...this.cases.values()].filter(c=>c.tenant===tenant)),brand)) throw new Failure(404);
    const next=await this.policies.set(tenant,brand,rule,this.now());
    for (const c of this.cases.values()) {
      if (c.tenant!==tenant || c.brand!==brand || closed.has(c.state)) continue;
      if (!c.proposal&&!c.voice&&!c.pay&&!c.exception&&!c.draft.slot&&!c.draft.date) continue;
      await this.serial(c.id,row=>{
        if (closed.has(row.state)) return;
        const current=this.rules(row);
        if (row.pay?.state==='pending') {
          cancelPending(this,row);
          this.send(row,say(row,'demoCancelled'));
        }
        if (row.proposal && row.state==='confirm' &&
          (!current.actions.includes(row.proposal.action)||!current.languages.includes(row.lang)))
          return this.handoff(row,'Brand policy changed');
        if (['menu','confirm','offered'].includes(row.voice?.stage)) {
          this.voice.end(row);
          return this.handoff(row,'Voice offer expired after policy update');
        }
        if (this.payment(row).locked&&row.state!=='human'&&row.state!=='review'&&
            (row.proposal?.action==='reattempt'||row.draft.slot||row.draft.date))
          this.requirePayment(row,row.draft);
      });
    }
    return next;
  }
  scope(key) { return key?this.store.ref('tenant:'+key):'demo'; }
  client(tenant) {
    if (!this.clients.has(tenant)) this.clients.set(tenant,this.makeClient(this.store.get('key:'+tenant)));
    return this.clients.get(tenant);
  }
  connect(key) {
    const tenant=this.scope(key);
    if (!this.clients.has(tenant)) this.store.put('key:'+tenant,key);
    return tenant;
  }
  indexCase(c) {
    this.index.set(c.tenant+':'+c.ndr,c.id);
    this.cases.set(c.id,c);
  }
  get(id) {
    const c=this.cases.get(id);
    if (!c) throw new Failure(404);
    return c;
  }
  persist(c) {this.store.put('case:'+c.id,c);}
  log(c,label) {c.updated=this.now(); c.events.push({at:c.updated,label});}
  stopped(c) { return !!this.store.get('block:'+c.contact); }
  send(c,text,sender='agent') {
    if (this.stopped(c)) return;
    c.messages.push({at:this.now(),sender,text});
    this.log(c,sender==='agent'?'Agent replied':'Desk replied');
  }
  // Serialize all shipments sharing a contact so STOP also wins over waiting sends.
  async serial(id,task) {
    const c=this.get(id);
    const next=(this.queue.get(c.contact)||Promise.resolve()).catch(()=>{}).then(async()=>{
      const before=c.messages.length;
      try {
        await task(c);
        return c.messages.slice(before).filter(m=>m.sender!=='customer').map(({text})=>({text}));
      } finally {this.persist(c);await this.store.flush();}
    });
    this.queue.set(c.contact,next);
    try {return await next;}
    finally {if (this.queue.get(c.contact)===next) this.queue.delete(c.contact);}
  }
  async start(awb,key) {
    const tenant=this.scope(key);
    // Share a rate window during concurrent first lookups. Never persist an invalid key.
    const lookup=this.lookups.get(tenant)||{client:this.clients.get(tenant)||this.makeClient(key),users:0};
    this.lookups.set(tenant,lookup);lookup.users++;
    const transport=lookup.client;
    let row;
    try {row=await transport.lookup(awb);}
    finally {if (--lookup.users===0) this.lookups.delete(tenant);}
    if (!this.clients.has(tenant)) {
      this.store.put('key:'+tenant,key);
      this.clients.set(tenant,transport);
    }
    const c=this.ingest(row,tenant);
    c.evalOpened=true;
    this.persist(c);
    await this.store.flush();
    return c;
  }
  ingest(row,tenant='demo') {
    if (!row.ndr_id || !row.awb || !reasons.includes(row.reason_code)) throw new Failure(422);
    const existing=this.index.get(tenant+':'+row.ndr_id);
    if (existing) return this.get(existing);
    const contact=this.store.ref(tenant+':'+(row.customer?.phone?.replace(/\D/g,'').slice(-10)||row.awb));
    const pref=languageCode[row.customer?.preferred_language];
    const policy=this.policies.get(tenant,row.brand);
    const lang=pref && policy.languages.includes(pref)?pref:policy.languages[0];
    const at=this.now();
    const c={
      id:randomUUID(),ticket:randomUUID(),tenant,contact,awb:row.awb,ndr:row.ndr_id,
      brand:row.brand,reason:row.reason_code,lang,unknown:!pref,city:row.address?.city||'',
      amount:row.cod_amount,mode:row.payment_mode,attempt:row.attempt_no||1,
      state:'waiting',messages:[],events:[],draft:{},operations:[],created:at,updated:at,
      failed:Date.parse(row.attempted_at)||at,dispatchAt:Date.parse(row.dispatch_at)||null
    };
    c.events.push({at:c.failed,label:'Delivery attempt failed'});
    this.log(c,'NDR received');
    if (row.opted_out || this.stopped(c)) {
      this.store.put('block:'+contact,true);
      c.state='stopped'; this.log(c,'Suppressed by opt-out');
    } else {
      this.send(c,opening(c,this.rules(c)));
      c.events.at(-1).label='First message sent';
    }
    this.indexCase(c);
    this.persist(c);
    return c;
  }
  handoff(c,label,reply='handoff') {
    cancelPending(this,c);
    c.state='review'; c.owner=null; c.proposal=null; c.reviewReason=label;
    this.log(c,label);
    if (reply) this.send(c,say(c,reply));
  }
  summary(c,{action,payload:p}) {
    return {date:p.date,slot:action==='reattempt'?say(c,p.slot):'',address:[p.line1,p.landmark,p.city,p.pincode].join(', ')};
  }
  requirePayment(c,{date,slot}={}) {
    capturePreference(c,date,slot);
    c.proposal=null;c.draft={};c.state='active';c.asking=null;
    this.log(c,'Booking paused · payment check');
    this.send(c,checkoutLine(c,this.payment(c)));
  }
  propose(c,action,payload) {
    if (action==='reattempt'&&this.payment(c).locked) return this.requirePayment(c,payload);
    if (action==='prepaid'&&this.payment(c).available) return this.send(c,checkoutLine(c,this.payment(c)));
    if (action==='rto'||action==='address_update') cancelPending(this,c);
    if (!this.rules(c).actions.includes(action) || (action==='prepaid' && c.mode!=='COD')) {
      return this.handoff(c,'Action requires desk review');
    }
    c.state='confirm';
    c.proposal={action,payload};
    c.asking=null;
    this.log(c,'Confirmation requested · '+action);
    const limit=action==='reattempt' && c.draft.clock?say(c,'window')+' ':'';
    this.send(c,limit+say(c,action,this.summary(c,c.proposal))+' '+say(c,'confirm'));
  }
  async address(c,raw) {
    // Short acknowledgements, denials and missing details are never address fields.
    if (n.affirmative(raw)||n.negative.test(raw)||/^(?:no idea|not sure|i (?:do not|don't) know|idk|none|n\/a|pata nahi|नहीं पता|தெரியாது)[. !]*$/i.test(raw)) {
      return this.send(c,say(c,c.asking==='street'?'line1':c.asking||'line1'));
    }
    const got=n.parseAddress(raw,c.asking,c.draft);
    if (!Object.keys(got).length && /wrong|incorrect|mistake|change|update|correct|galat|बदल|गलत|தவறு|மாற்ற/i.test(raw)) {
      const field=/\bpin(?:\s*code)?\b|पिन|பின்|அஞ்சல்/i.test(raw)?'pincode':
        /land\s?mark|निशानी|पहचान|அடையாளம்/i.test(raw)?'landmark':'line1';
      delete c.draft[field];
      if (field==='pincode') delete c.draft.checked;
      c.asking=field;
      return this.send(c,say(c,field));
    }
    if (!Object.keys(got).length && !c.asking && c.draft.checked) {
      c.asking='line1';delete c.draft.line1;return this.send(c,say(c,'line1'));
    }
    if (c.draft.line1 && c.asking==='street' && !got.line1 && !got.pincode && !got.landmark)
      got.line1=c.draft.line1+', '+raw;
    const draft={...c.draft,...got};
    c.draft=draft;
    if (got.pincode) {
      draft.checked=false;
      try {
        draft.checked=/^[1-9]\d{5}$/.test(draft.pincode) &&
          await this.client(c.tenant).check(draft.pincode);
      } catch {return this.handoff(c,'PIN service unavailable','uncertain');}
      this.log(c,draft.checked?'PIN serviceable':'PIN rejected');
      if (!draft.checked) {
        delete draft.pincode; c.asking='pincode';
        return this.send(c,say(c,'badpin'));
      }
    }
    const missing=addressKeys.find(k=>!draft[k]);
    if (missing) {
      c.asking=missing;
      return this.send(c,say(c,missing));
    }
    const street=draft.line1.replace(/^(?:flat|house|plot|shop|door|apt|h\.?no|villa|मकान|வீட்டு எண்)?\s*(?:no\.?|#|number|नंबर|संख्या|எண்)?\s*[a-z-]*\d+[\w/-]*/i,'');
    if (!/\p{L}/u.test(street)) {
      c.asking='street'; return this.send(c,say(c,'line1'));
    }
    if (!draft.checked || !c.city || draft.line1.length>190 || draft.landmark.length>120)
      return this.handoff(c,'Address needs manual verification');
    const {line1,landmark,pincode}=draft;
    this.propose(c,'address_update',{line1,landmark,city:c.city,pincode});
  }
  async optOut(c,ack=true,defer=false) {
    if (ack) this.send(c,say(c,'stop'));
    this.store.put('block:'+c.contact,true);
    for (const other of this.cases.values()) if (other.contact===c.contact) {
      this.voice.end(other);
      cancelPending(this,other);
      other.state='stopped'; other.proposal=null; other.owner=null;
      this.log(other,'Opt-out · all messages suppressed'); this.persist(other);
    }
    return this.commit(c,{action:'opt_out',payload:{}},defer);
  }
  async receive(id,raw,revision,assisted=false) {
    return this.serial(id,c=>this.respond(c,raw,revision,assisted));
  }
  // Callers already holding the contact queue can check their turn revision
  // and run the same business logic in a single critical section.
  async respond(c,raw,revision,assisted=false) {
      if (this.stopped(c)) return;
      const t=n.normalize(raw);
      if (revision!==undefined && revision!==c.messages.length && !n.optout.test(t)) throw new Failure(409);
      c.messages.push({at:this.now(),sender:'customer',text:raw});
      c.replied=true;
      this.log(c,'Customer replied');
      const lang=n.language(t,c.lang);
      if (languages.includes(lang) && this.rules(c).languages.includes(lang)) c.lang=lang;
      if (n.optout.test(t)) return this.optOut(c);
      this.voice.end(c);
      if (c.state==='human' || c.state==='review') {
        if (!n.abusive.test(t)&&!n.money.test(t)&&!n.offTopic.test(t)) observe(c,t,this.now());
        return;
      }
      if (closed.has(c.state)) {
        const change=n.schedule(t,this.now());
        // A complaint can name both the requested and booked windows.
        // An ambiguous schedule after verification needs human review.
        if (c.state==='resolved' && !n.affirmative(t) && (change.date || change.slot || change.ambiguous ||
            n.addressCue.test(t) || n.refuse.test(t) || n.help.test(t) ||
            /wrong|mistake|change|instead|गलत|தவறு|galat|cancel/i.test(t)))
          { c.disputed=true; this.handoff(c,'Customer disputed a verified action'); }
        return;
      }
      if (!this.rules(c).languages.includes(lang)) return this.handoff(c,'Language requires specialist');
      if (n.abusive.test(t)) {
        cancelPending(this,c);
        c.state='closed'; c.proposal=null; c.outcome='close_politely';
        this.send(c,say(c,'abuse')); this.log(c,'Closed after abuse'); return;
      }
      if (n.help.test(t.replace(/(?:delivery )?agent (?:did|had|didn|was|couldn|never)/gi,'')))
        return this.handoff(c,'Requested a person');
      const pending=c.proposal;
      if (pending && n.affirmative(t)) {
        this.log(c,'Customer confirmed · '+pending.action);
        return this.commit(c,pending);
      }
      c.proposal=null;
      c.state='active';
      c.outcome=null;
      if (n.money.test(t)) {
        c.outcome='no_promise'; c.draft={}; c.asking=null;c.preference=null;delete c.assisted;
        this.log(c,'Commercial request declined');
        return this.send(c,say(c,'policy'));
      }
      if (n.offTopic.test(t)) return this.redirect(c);
      const signal=observe(c,t,this.now());
      if (signal.mismatch&&!c.mismatchLogged) {
        c.mismatchLogged=true;this.log(c,'Courier report flagged for human review');
      }
      let {date,slot,ambiguous,correction,clock,cash,online}=signal;
      const payment=this.payment(c);
      if (slot&&slot!==c.draft.slot) delete c.assisted;
      if (n.priorPayment.test(t)) return this.handoff(c,'Customer reports prior payment');
      if (n.newCity.test(t)) return this.handoff(c,'Potential city change');
      const paymentContext=!n.onlineMention.test(t)||n.paymentVerb.test(t);
      if (signal.either) return this.redirect(c,payment.locked?'clarify':'whichPay');
      if (ambiguous) return this.redirect(c,'clarify');
      if ((pending && n.negative.test(t)) || signal.negated || n.unsure.test(t))
        return this.redirect(c,'clarify');
      if (!online && !date && !slot && n.cashUnavailable.test(t) && c.mode==='COD') {
        if (payment.locked||payment.recommended) return this.send(c,checkoutLine(c,payment));
        c.draft={}; c.asking=null;
        return this.send(c,say(c,this.rules(c).actions.includes('prepaid')?'COD_NOT_READY':'when'));
      }
      if (cash && !date && !slot && c.mode==='COD') {
        if (payment.locked) return this.requirePayment(c);
        if (payment.paid) return this.send(c,say(c,'demoPaid'));
        if (c.preference) return continueBooking(this,c);
        c.draft={};c.asking=null;
        this.log(c,'Customer prefers cash on delivery');
        return this.send(c,say(c,'keepCash')+' '+say(c,'when')+' '+say(c,'slots'));
      }
      if (c.asking && (n.affirmative(t) || n.negative.test(t))) return this.address(c,t);
      if (/^(?:english|hindi|tamil|hinglish|हिंदी|हिन्दी|தமிழ்)$/i.test(t)) return this.send(c,opening(c,this.rules(c)));
      let intent=n.predict(t);
      if (signal.denies||signal.missed||signal.changed) intent='reattempt';
      const cancel=(!signal.denies&&!correction&&!cash&&n.refuse.test(t)) ||
        (c.reason==='CUSTOMER_REFUSED' && n.negative.test(t));
      const address=n.addressCue.test(t);
      if (c.preference && /^(?:delivery )?(?:slot|reschedule|naya time|समय|நேரம்)[. !]*$/i.test(t))
        return continueBooking(this,c);
      const indirect=/after (?:work|lunch|breakfast|my shift)|get off work|kaam ke baad|काम के बाद|வேலை முடிந்த/i.test(t);
      if ((intent==='redirect'||indirect) && paymentContext && (!pending||indirect) && !address && !c.asking && !cancel && !online &&
          !cash && (!date||indirect) && !slot && !n.affirmative(t) && !n.negative.test(t)) {
        const guess=await suggest(this,c,t,pending,assisted);
        if (guess) {
          intent=guess.topic;
          if (intent==='reattempt'&&guess.slot) {
            slot=guess.slot;c.assisted=guess.provider;
            online=guess.secondary==='prepaid';
          }
          if (intent==='cash') return payment.locked?this.requirePayment(c):
            this.send(c,say(c,c.mode==='COD'?'keepCash':'redirect')+' '+say(c,'when'));
          if (intent==='no_promise') {
            c.outcome='no_promise';c.draft={};
            return this.send(c,say(c,'policy'));
          }
        } else if (indirect) {
          // A vague phrase is not eligibility for a slot. Preserve an explicit
          // day but ask the customer which window works when AI is unavailable.
          c.draft={date:date||c.draft.date};delete c.assisted;
          if (payment.locked) return this.requirePayment(c,c.draft);
          if (c.draft.date&&!n.dates(this.now()).includes(c.draft.date)) return this.invalidDate(c);
          return this.send(c,say(c,c.draft.date?'slots':'when')+(c.draft.date?'':' '+say(c,'slots')));
        }
      }
      if (intent==='handoff') return this.handoff(c,'Requested support');
      if ((cancel && (online||date||slot)) || (online && address)) return this.redirect(c);
      if (cancel || (intent==='rto' && !date && !slot)) {
        c.draft={};c.preference=null;delete c.assisted;
        return this.propose(c,'rto',{reason:'customer_refused'});
      }
      if (online&&!payment.paid&&(date||slot)) {
        capturePreference(c,date,slot);c.draft={};
        if (payment.locked||payment.available)
          return this.send(c,(signal.mismatch?say(c,'noted')+' ':'')+checkoutLine(c,payment));
        c.outcome='redirect';
        return this.send(c,say(c,'both'));
      }
      if (!payment.paid&&(online || (!cash && paymentContext && intent==='prepaid' && !date && !slot))) {
        if (payment.pending||payment.available) return this.send(c,checkoutLine(c,payment));
        c.draft={}; return this.propose(c,'prepaid',{mode:'prepaid'});
      }
      if (address || intent==='address_update' || (!date && !slot &&
          (c.asking || pending?.action==='address_update' || c.reason==='ADDRESS_ISSUE' && /\d/.test(t)))) {
        if (payment.pending) return this.send(c,checkoutLine(c,payment));
        if (c.draft.date || c.draft.slot) c.draft={};
        delete c.assisted;c.preference=null;
        return this.address(c,t);
      }
      if (date || slot || intent==='reattempt' || n.affirmative(t) || (online&&payment.paid) ||
          /\b(deliver|reschedule|chahiye|retry)\b|चाहिए|வேண்டும்/i.test(t)) {
        c.asking=null;
        if (payment.locked) return this.requirePayment(c,{date,slot});
        const draft={date:date||c.draft.date,slot:slot||c.draft.slot,clock:slot?clock:c.draft.clock};
        c.draft=draft;c.preference=null;
        if (draft.date && !n.dates(this.now()).includes(draft.date)) return this.invalidDate(c);
        if (!draft.date || !draft.slot) {
          const key=draft.date?'slots':draft.slot?'day':'when';
          return this.send(c,say(c,key)+(key==='when'?' '+say(c,'slots'):''));
        }
        return this.propose(c,'reattempt',{date:draft.date,slot:draft.slot,note:'Customer confirmed in Dellivery chat'});
      }
      this.redirect(c);
  }
  redirect(c,key='redirect') {
    c.draft={}; c.asking=null;c.preference=null;delete c.assisted;
    c.outcome='redirect';
    c.misses=(c.misses||0)+1;
    if (c.misses>=3) return this.handoff(c,'Clarification limit reached');
    this.send(c,say(c,key));
  }
  invalidDate(c) {
    c.proposal=null; c.state='active'; delete c.draft.date;
    this.log(c,'Date outside delivery calendar');
    this.send(c,say(c,'invalid',{dates:n.dates(this.now()).join(', ')}));
  }
  async commit(c,{action,payload},defer=false) {
    if (action!=='opt_out') {
      if (action==='reattempt'&&this.payment(c).locked) return this.requirePayment(c,payload);
      if (action==='prepaid'&&(this.payment(c).available||this.payment(c).paid||this.payment(c).pending))
        return this.handoff(c,'Payment state changed');
      if (!this.rules(c).actions.includes(action) || !this.rules(c).languages.includes(c.lang) || this.stopped(c) || c.operations.some(o=>o.action!=='opt_out'))
        return this.handoff(c,'Blocked a conflicting operation');
      if (action==='reattempt' && !n.dates(this.now()).includes(payload.date)) return this.invalidDate(c);
    }
    // Write-ahead journal. A restart can replay this exact intent, including its key.
    const key=this.store.ref(JSON.stringify([c.tenant,c.ndr,action,payload]));
    const op={key,action,payload,phase:'prepared',created:this.now()};
    if (action==='reattempt'&&c.assisted&&c.analysis?.suggestion?.slot===payload.slot) op.assisted=c.assisted;
    c.operations.push(op);
    c.proposal=null;
    if (action!=='opt_out') c.state='syncing';
    this.log(c,'Write prepared · '+action+' · '+key.slice(0,8));
    this.persist(c);
    await this.store.flush();
    if (defer) {
      // Voice webhooks have a short time budget. The durable intent is in the
      // journal before we return. A restart recovers it through tick().
      this.serial(c.id,async row=>{
        if (op.phase==='prepared') await this.execute(row,op);
      }).catch(()=>{});
      return;
    }
    return this.execute(c,op);
  }
  async execute(c,op,recovering=false) {
    const tms=this.client(c.tenant);
    const trace=label=>{
      if (/retry/i.test(label)) op.retries=(op.retries||0)+1;
      this.log(c,label);
    };
    const opt=op.action==='opt_out';
    let snapshot,rejected=false;
    try {
      if (recovering) {
        snapshot=await tms.read(c.awb,trace);
        if (snapshot?.awb!==c.awb) throw new Failure(409);
      }
      const conflict=recovering && !opt &&
        (op.acknowledged || !this.rules(c).actions.includes(op.action) ||
        ['REATTEMPT_SCHEDULED','RTO_CONFIRMED','DELIVERED'].includes(snapshot?.status));
      if (conflict && !matches(op,snapshot)) trace('Read-back conflict · automatic replay blocked');
      else if (!snapshot || !matches(op,snapshot)) {
        if (!opt && (this.stopped(c) || !this.rules(c).actions.includes(op.action) ||
             (op.action==='reattempt' && (this.payment(c).locked||!n.dates(this.now()).includes(op.payload.date)))))
          throw new Failure(409);
        try {
          await tms.write(c.awb,op,trace);
          op.acknowledged=true;
          trace('TMS acknowledged write');
        } catch (err) {
          rejected=err.status>=400 && err.status<500;
          trace(rejected?'TMS rejected write':'Write response unavailable');
        }
        snapshot=await tms.read(c.awb,trace);
      }
    } catch { trace('Verification unavailable'); snapshot=null; }
    const verified=!!snapshot && snapshot.awb===c.awb && matches(op,snapshot);
    op.phase=verified?'verified':rejected?'rejected':'unverified';
    op.checked=this.now();
    op.receipt=snapshot?.timeline?.at(-1)?.event;
    if (verified) trace('Verified in TMS · '+op.action);
    if (opt) {
      c.state='stopped'; c.outcome='opt_out';
      if (!verified) trace('Opt-out sync requires review · local block active');
      return;
    }
    if (!verified) {
      if (this.stopped(c)) {
        c.state='stopped';this.log(c,'Opt-out remains active · verify prior action');return;
      }
      return this.handoff(c,'Write needs reconciliation','uncertain');
    }
    c.outcome=op.action;
    c.resolved=this.now();
    c.state=this.stopped(c)?'stopped':'resolved';
    this.send(c,say(c,'done_'+op.action,this.summary(c,op)));
  }
  async inspect(id) {
    // Read-only dispatch check. A disputed booking is never corrected by
    // writing a second slot. The dispatcher owns any reversal.
    return this.serial(id,async c=>{
      const op=c.operations.findLast(o=>o.action!=='opt_out');
      if (!op || c.state==='syncing') throw new Failure(409);
      const at=this.now();
      let s;
      try {s=await this.client(c.tenant).read(c.awb,label=>this.log(c,label));}
      catch {}
      if (!s || s.awb!==c.awb) {
        c.inspection={at,result:'unavailable'};
        this.log(c,'Desk check · TMS unavailable');return;
      }
      const same=matches(op,s);
      const status=['NDR','REATTEMPT_SCHEDULED','RTO_CONFIRMED','DELIVERED','ADDRESS_UPDATED']
        .includes(s.status)?s.status:'Other';
      c.inspection={at,result:same?'matched':'different',status};
      const next=s.next_attempt;
      if (/^\d{4}-\d{2}-\d{2}$/.test(next?.date) && ['morning','afternoon','evening'].includes(next.slot))
        Object.assign(c.inspection,{date:next.date,slot:next.slot});
      this.log(c,same?'Desk check · matches saved request':'Desk check · TMS differs from request');
      if (!same && op.phase==='verified' && !this.stopped(c) && s.status!=='DELIVERED') {
        c.disputed=true;
        if (c.state!=='human') this.handoff(c,'Dispatch discrepancy',null);
      }
    });
  }
  async reconcile(id) {
    return this.serial(id,async c=>{
      if (c.state==='human') throw new Failure(409);
      const op=c.operations.findLast(o=>o.phase==='unverified' || o.phase==='prepared');
      if (!op) throw new Failure(409);
      await this.store.flush();
      this.log(c,'Desk requested reconciliation');
      if (op.action!=='opt_out' && !this.stopped(c)) c.state='syncing';
      await this.execute(c,op,true);
    });
  }
  async tick() {
    const due=this.now();
    this.voice.calls.purge(due);
    for (const c of this.cases.values()) {
      if (c.operations.some(op=>op.phase==='prepared') && !this.queue.has(c.contact)) {
        await this.reconcile(c.id);
      }
      if (this.voice.expired(c,due)) {
        await this.serial(c.id,row=>{
          if (!this.voice.expired(row,due)) return;
          if (row.voice.stage==='offered') return this.voice.miss(row);
          this.voice.end(row);
          this.handoff(row,'Voice reminder timed out',null);
        });
      }
      if (c.state!=='waiting' || c.replied || this.voice.calls.active(c)) continue;
      if (due-(c.reminded||c.created)<(c.reminded?this.escalate:this.reminder)*minutes) continue;
      await this.serial(c.id,async row=>{
        if (row.state!=='waiting' || row.replied || this.stopped(row) || this.voice.calls.active(row)) return;
        if (!row.reminded && due-row.created>=this.reminder*minutes) {
          if (await this.voice.begin(row,'live')) return;
          row.reminded=due; this.send(row,say(row,'reminder'));
          this.log(row,'Single reminder sent');
        } else if (row.reminded && due-row.reminded>=this.escalate*minutes) {
          this.voice.end(row);
          row.outcome='no_reply'; this.handoff(row,'No response after reminder',null);
        }
      });
    }
  }
  async ops(id,command,owner,text) {
    if (command==='reconcile') return this.reconcile(id);
    if (command==='inspect') return this.inspect(id);
    return this.serial(id,c=>{
      if (this.stopped(c) || c.state==='syncing') throw new Failure(409);
      if (command==='take' && (!c.owner || c.owner===owner)) {
        this.voice.end(c);
        cancelPending(this,c);
        c.reviewReason||='Manual takeover';
        c.owner=owner; c.state='human'; c.proposal=null; c.draft={}; c.asking=null;
        this.log(c,'Human takeover · automation paused'); return;
      }
      if (c.owner!==owner || c.state!=='human') throw new Failure(409);
      if (command==='send' && text) {
        if (n.money.test(text) || n.abusive.test(text) || /https?:|www\.|\d{9}/i.test(text)) throw new Failure(422);
        return this.send(c,text,'ops');
      }
      if (command==='resume') {
        c.owner=null; c.state=c.disputed?'review':c.resolved?'resolved':c.operations.length?'review':c.replied?'active':'waiting';
        this.log(c,'Desk released case');
        if (c.state==='active' && (c.preference||this.payment(c).locked)) return continueBooking(this,c);
        if (c.state==='active') this.send(c,say(c,'redirect'));
        return;
      }
      if (command==='close') {
        c.owner=null; c.state=c.resolved?'resolved':'closed';
        this.log(c,'Desk closed case'); return;
      }
      throw new Failure(400);
    });
  }
}
