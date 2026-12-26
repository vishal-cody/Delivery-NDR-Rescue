import test from 'node:test';
import assert from 'node:assert/strict';
import {checkWrites} from '../scripts/acceptance.js';
import {sample} from '../src/demo.js';
import {reasons} from '../src/agent.js';
import {Window} from '../src/tms.js';

test('five multilingual evaluator flows use the sandbox contract and tolerate a committed response loss',async()=>{
  const rows=reasons.map((reason,index)=>{
    const row=sample(index+20,reason,'en',Date.now());
    row.address.pincode='600020';
    return row;
  });
  const shipments=new Map(rows.map(r=>[r.awb,{awb:r.awb,status:'NDR',opted_out:false,payment_mode:'COD',
    address:r.address,timeline:[{event:'DELIVERY_FAILED'}]}]));
  const pins=[],writes=[],results=[],receipts=new Map();
  const request=async(url,init)=>{
    const {origin,pathname,searchParams}=new URL(url);
    if (origin!=='https://d2fx6o52qv8n2b.cloudfront.net'||init.headers.Authorization!=='Bearer test-only')
      return new Response(null,{status:401});
    if (pathname==='/v1/ndr') {
      const awb=searchParams.get('awb');
      return Response.json({data:awb?rows.filter(r=>r.awb===awb):rows,next_page:null});
    }
    const [,version,section,awb,action]=pathname.split('/');
    if (section==='pincodes') {
      pins.push(awb);
      return Response.json({valid:true,serviceable:awb==='600020'});
    }
    const shipment=shipments.get(awb);
    if (version!=='v1'||section!=='shipments'||!shipment) return new Response(null,{status:404});
    if (init.method==='GET') return Response.json(shipment);
    const op=init.headers['Idempotency-Key'];
    if (!op) return new Response(null,{status:400});
    writes.push({op,action,body:init.body});
    if (receipts.has(op)) return Response.json(receipts.get(op));
    const data=JSON.parse(init.body);
    switch(action) {
      case 'reattempt': shipment.next_attempt=data;shipment.status='REATTEMPT_SCHEDULED';break;
      case 'address': shipment.address=data;break;
      case 'payment-mode': shipment.payment_mode='PREPAID_PENDING';break;
      case 'rto': shipment.status='RTO_CONFIRMED';break;
      case 'opt-out': shipment.opted_out=true;break;
      default: return new Response(null,{status:400});
    }
    shipment.timeline.push({event:action});
    receipts.set(op,shipment);
    return Response.json(shipment);
  };
  let clock=0;
  const gate=new Window(()=>clock,async ms=>{clock+=ms;});
  await checkWrites({key:'test-only',request,gate,record:(...args)=>results.push(args)});
  assert.ok(clock>=60000,'The run should cross a rate window');
  assert.deepEqual(pins,['999999','600020']);
  assert.equal(results.length,5);
  assert.ok(results.every(([,verified,,delta])=>verified==='verified'&&delta===1));
  assert.equal(receipts.size,5);
  assert.equal(writes.length,6);
  assert.deepEqual(writes[0],writes[1]);
  assert.deepEqual(writes.slice(1).map(w=>w.action),['reattempt','address','payment-mode','rto','opt-out']);
});
