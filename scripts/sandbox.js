import {Desk} from '../src/agent.js';
import {Store} from '../src/store.js';
import {matches,Transport} from '../src/tms.js';
import {api} from '../src/server.js';
import {once} from 'node:events';
import {dates} from '../src/understand.js';
import assert from 'node:assert/strict';

const key=process.env.TMS_API_KEY;
if (!key || process.env.ALLOW_SANDBOX_WRITES!=='yes') throw new Error('Set a dedicated test tenant and ALLOW_SANDBOX_WRITES=yes');
const target=process.env.RELAY_TEST_ORIGIN;
if (target && (!target.startsWith('https://') || new URL(target).origin!==target))
  throw new Error('Use an approved HTTPS origin without a trailing slash for RELAY_TEST_ORIGIN');
let dropped=false;
const tms=new Transport(key,{request:async(url,init)=>{
  const r=await fetch(url,init);
  if (!dropped && init.method==='POST' && url.endsWith('/reattempt') && r.ok) {
    dropped=true;
    await r.arrayBuffer();
    throw new Error('Simulated connection loss after commit');
  }
  return r;
}});
const store=new Store(), desk=new Desk(store,{makeClient:()=>tms});
const choices=[
  ['CUSTOMER_NOT_REACHABLE',dates(Date.now()).at(-1)+' evening','reattempt'],
  ['ADDRESS_ISSUE','Flat 21, Lotus Road, near City Library, PIN ','address_update'],
  ['COD_NOT_READY','Pay via UPI','prepaid'],
  ['CUSTOMER_REFUSED','Return to sender','rto'],
  ['FUTURE_DELIVERY_REQUESTED','STOP','opt_out']
];
const page=(await tms.pages().next()).value;
const server=target?null:api(desk,{evalOn:true,token:'local-test-only'});
if (server) {
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
}
const origin=target||'http://127.0.0.1:'+server.address().port;
const hook=async(path,body)=>{
  const res=await fetch(origin+'/api/eval/conversations'+path,{
    method:'POST',redirect:'error',signal:AbortSignal.timeout(150000),
    headers:{'Content-Type':'application/json'},body:JSON.stringify(body)
  });
  assert.ok(res.ok,'Evaluator returned HTTP '+res.status);
  const data=await res.json();
  assert.ok(data.messages.length && data.messages.every(m=>typeof m.text==='string'));
  return data;
};
try {
for (const [reason,text,expected] of choices) {
  if (process.argv[2] && process.argv[2]!==expected) continue;
  const event=page.find(e=>e.reason_code===reason);
  assert.ok(event,'No matching fresh shipment on first page');
  const {conversation_id:id}=await hook('',{awb:event.awb,tms_api_key:key});
  const c=server?desk.get(id):null;
  const send=text=>hook('/'+id+'/messages',{text});
  const before=await tms.read(event.awb);
  await send(text+(expected==='address_update'?event.address.pincode:''));
  if (expected!=='opt_out') {
    if (c) assert.equal(c.state,'confirm');
    await send('yes');
  }
  const after=await tms.read(event.awb);
  const delta=after.timeline.length-before.timeline.length;
  const payload=expected==='reattempt'?{date:text.split(' ')[0],slot:'evening'}:
    expected==='address_update'?{line1:'Flat 21, Lotus Road',landmark:'City Library',
      city:event.address.city,pincode:event.address.pincode}:{};
  const verified=matches({action:expected,payload},after) && (!c || c.operations[0]?.phase==='verified');
  console.log(expected,verified?'verified':'failed','timeline delta',delta,'receipt',after.timeline.at(-1).event);
  if (!verified) {
    console.log('Fields present',Object.keys(after),Object.keys(after.address||{}),
      'status',after.status,'payment',after.payment_mode);
    process.exitCode=1;
  }
  assert.equal(delta,1);
  if (server && expected==='reattempt') assert.equal(dropped,true);
}
} finally {
  server?.close();
  store.db.close();
}
