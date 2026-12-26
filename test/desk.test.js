import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Store} from '../src/store.js';
import {Desk} from '../src/agent.js';
import {sample} from '../src/demo.js';
import {report,triage,audit} from '../src/operations.js';
import {Transport} from '../src/tms.js';

const now=Date.parse('2026-12-22T09:00:00+05:30');
function setup(t) {
  const store=new Store();t.after(()=>store.db.close());
  const desk=new Desk(store,{now:()=>now});
  const c=desk.ingest(sample(0,'COD_NOT_READY','en',now));
  return {store,desk,c};
}
test('brand rules persist, reject stale edits and invalidate pending prohibited proposals',async t=>{
  const {desk,c,store}=setup(t);
  await desk.receive(c.id,'UPI please');
  assert.equal(c.proposal.action,'prepaid');
  const edit={...desk.rules(c),actions:['reattempt'],languages:['en']};
  await desk.setPolicy('demo',c.brand,edit);
  assert.equal(c.state,'review');
  await desk.receive(c.id,'yes');
  assert.equal(c.operations.length,0);
  const restarted=new Desk(store);
  assert.deepEqual(restarted.rules(c).actions,['reattempt']);
  assert.ok(restarted.policies.get('other',c.brand).actions.includes('prepaid'));
  await assert.rejects(()=>desk.setPolicy('demo',c.brand,edit),err=>err.status===409);
  for (const field of [{actions:['refund']},{tone:'aggressive'},{languages:[]}]) {
    await assert.rejects(()=>desk.setPolicy('demo',c.brand,{...edit,version:1,...field}),err=>err.status===422);
  }
  await desk.receive(c.id,'STOP');
  assert.equal(c.operations[0].phase,'verified');
});
test('eligibility, follow-up priority, ledger and disputed booking are distinct',async t=>{
  const {desk,c,store}=setup(t);
  const other=desk.ingest({...sample(1,'ADDRESS_ISSUE','hi',now),opted_out:true});
  assert.equal(triage(other,now).priority,0);
  const active=desk.ingest(sample(2,'CUSTOMER_NOT_REACHABLE','en',now));
  assert.equal(triage(active,now+7200000).priority,3);
  assert.equal(triage(active,now).dispatchAt,null);
  store.put('drop:'+c.awb,true);
  await desk.receive(c.id,'tomorrow morning');await desk.receive(c.id,'yes');
  assert.equal(triage(c,now).priority,0);
  await desk.receive(c.id,'You booked the wrong day');
  assert.equal(triage(c,now).priority,4);
  const all=[...desk.cases.values()];
  const stats=report(all,now);
  assert.equal(stats.total,3);assert.equal(stats.eligible,2);
  assert.equal(stats.within,2);assert.equal(stats.rescued,1);
  assert.equal(stats.disputes,1);assert.equal(stats.review,1);
  assert.equal(stats.languages.en.rescued,1);
  const records=audit(all);
  assert.equal(records[0].retries,1);
  assert.equal(records[0].key.length,10);
  assert.ok(!JSON.stringify(records).includes(c.ticket));
});
test('the dispatch check retains human ownership, is read only and excludes address fields',async t=>{
  const {desk,c}=setup(t);
  await desk.receive(c.id,'tomorrow morning');await desk.receive(c.id,'yes');
  await desk.receive(c.id,'You got the time wrong');
  await desk.ops(c.id,'take','Priya');
  const tms=desk.client('demo'),count=c.messages.length;
  let writes=0;tms.write=async()=>{writes++;};
  await desk.ops(c.id,'inspect','Priya');
  assert.equal(c.inspection.result,'matched');
  tms.read=async()=>({awb:c.awb,status:'REATTEMPT_SCHEDULED',next_attempt:{
    date:'2026-12-23',slot:'evening',note:'private note'},address:{line1:'Private street'}});
  await desk.ops(c.id,'inspect','Priya');
  assert.equal(c.inspection.result,'different');assert.equal(c.inspection.slot,'evening');
  assert.doesNotMatch(JSON.stringify(c.inspection),/private/i);
  assert.equal(c.messages.length,count);assert.equal(writes,0);
  assert.equal(c.owner,'Priya');assert.equal(c.state,'human');
  await desk.ops(c.id,'resume','Priya');
  assert.equal(c.state,'review');
  assert.equal(report([c],desk.now()).disputedRescues,1);
});
test('a different courier instruction blocks even a same-key replay after an uncertain write',async t=>{
  const {desk,c}=setup(t);
  const tms=desk.client('demo');
  let writes=0;
  tms.write=async()=>{writes++;throw new Error('no reply');};
  tms.read=async()=>({awb:c.awb,status:'REATTEMPT_SCHEDULED',next_attempt:{date:'2026-12-23',slot:'evening'}});
  await desk.receive(c.id,'tomorrow morning');await desk.receive(c.id,'yes');
  assert.equal(c.state,'review');
  await desk.reconcile(c.id);
  assert.equal(writes,1);assert.equal(c.operations[0].phase,'unverified');
  assert.ok(c.events.some(e=>e.label.includes('replay blocked')));
  await desk.ops(c.id,'take','A');
  await assert.rejects(()=>desk.reconcile(c.id),e=>e.status===409);
  await desk.receive(c.id,'STOP');
  assert.ok(desk.stopped(c));
});
test('transport counters count actual retries and contain no payloads or secrets',async()=>{
  let count=0;
  const tms=new Transport('not-logged',{sleep:async()=>{},request:async()=>{
    if (!count++) return new Response('{}',{status:500});
    return Response.json({ok:true});
  }});
  await tms.write('example',{action:'address_update',payload:{line1:'private street'},key:'secret-id'});
  const metrics=tms.metrics();
  assert.equal(metrics.faults,1);assert.equal(metrics.retries,1);assert.equal(metrics.used,2);
  assert.doesNotMatch(JSON.stringify(metrics),/not-logged|private street|secret-id/);
});
