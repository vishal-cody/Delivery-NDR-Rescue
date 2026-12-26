import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Desk} from '../src/agent.js';
import {Store} from '../src/store.js';
import {Transport} from '../src/tms.js';
import {report} from '../src/operations.js';
import {sample} from '../src/demo.js';

const now=()=>Date.parse('2026-12-22T04:30:00Z');

function outage(t) {
  const db=new Store();
  t.after(()=>db.db.close());
  const event=sample(25,'CUSTOMER_NOT_REACHABLE','en',now());
  const state={awb:event.awb,status:'NDR',timeline:[{event:'DELIVERY_FAILED'}]};
  const attempts=[];
  let available=false;
  const transport=new Transport('fixture',{sleep:async()=>{},request:async(url,init)=>{
    if (init.method==='GET') return Response.json(state);
    const data=JSON.parse(init.body);
    attempts.push({endpoint:new URL(url).pathname.split('/').pop(),data,key:init.headers['Idempotency-Key']});
    if (!available) return Response.json({error:{code:'INTERNAL'}},{status:500});
    if (url.endsWith('/opt-out')) state.opted_out=true;
    else {state.status='REATTEMPT_SCHEDULED';state.next_attempt=data;}
    state.timeline.push({event:state.opted_out?'CUSTOMER_OPTED_OUT':state.status});
    return Response.json(state);
  }});
  const desk=new Desk(db,{now,makeClient:()=>transport});
  const c=desk.ingest(event,desk.connect('fixture'));
  return {desk,c,state,attempts,recover(){available=true;}};
}

test('TMS accepts reads but every write fails. The same intent recovers once after desk review',async t=>{
  const {desk,c,state,attempts,recover}=outage(t);
  await desk.receive(c.id,'Tomorrow evening');
  const replies=await desk.receive(c.id,'yes');
  assert.match(replies[0].text,/can’t confirm/i);
  assert.equal(c.state,'review');
  assert.equal(c.operations[0].phase,'unverified');
  assert.equal(attempts.length,5);
  assert.equal(state.timeline.length,1);
  assert.equal(report([c],now()).rescued,0);
  await desk.tick();
  await desk.receive(c.id,'yes');
  await desk.inspect(c.id);
  assert.equal(c.inspection.result,'different');
  assert.equal(attempts.length,5);
  recover();
  await desk.reconcile(c.id);
  assert.equal(attempts.length,6);
  for (const attempt of attempts) assert.deepEqual(attempt,attempts[0]);
  assert.equal(attempts[0].key,c.operations[0].key);
  assert.equal(state.timeline.length,2);
  assert.equal(c.state,'resolved');
  assert.equal(report([c],now()).rescued,1);
  await assert.rejects(desk.reconcile(c.id),e=>e.status===409);
  assert.equal(attempts.length,6);
});

test('STOP persists through an outage, including a later successful opt-out sync',async t=>{
  const {desk,c,state,attempts,recover}=outage(t);
  await desk.receive(c.id,'STOP');
  assert.equal(c.state,'stopped');
  assert.equal(c.operations[0].phase,'unverified');
  assert.equal(attempts.length,5);
  const count=c.messages.length;
  assert.deepEqual(await desk.receive(c.id,'tomorrow morning'),[]);
  recover();
  await desk.reconcile(c.id);
  assert.equal(state.opted_out,true);
  assert.equal(c.messages.length,count);
  assert.equal(c.state,'stopped');
  assert.equal(c.operations[0].phase,'verified');
  assert.equal(attempts.length,6);
  assert.equal(new Set(attempts.map(a=>a.key)).size,1);
  assert.ok(attempts.every(a=>a.endpoint==='opt-out'));
  assert.equal(report([c],now()).rescued,0);
});
