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
