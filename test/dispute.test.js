import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Desk} from '../src/agent.js';
import {Store} from '../src/store.js';
import {sample} from '../src/demo.js';

const now=Date.parse('2026-12-22T09:00:00+05:30');
async function booked(t,lang='en') {
  const store=new Store(),desk=new Desk(store,{now:()=>now});
  t.after(()=>store.db.close());
  const c=desk.ingest(sample(0,'CUSTOMER_NOT_REACHABLE',lang,now));
  const send=message=>desk.receive(c.id,message);
  await send('tomorrow morning');await send('yes');
  assert.equal(c.state,'resolved');
  const snapshot=()=>desk.client('demo').snapshot(c.awb);
  assert.equal(snapshot().timeline.length,1);
  return {c,send,snapshot};
}

for (const [lang,objection] of [
  ['en','I wanted evening, not morning'],
  ['en','I said evening but you booked morning'],
  ['en','I had requested 6 pm, you sent 10 am'],
  ['hinglish','Maine shaam bola tha subah nahi'],
  ['hi','मैंने शाम बोला था, सुबह नहीं'],
  ['ta','காலை இல்லை, மாலை கேட்டேன்']
]) test('send a disputed slot to ops once · '+objection,async t=>{
  const {c,send,snapshot}=await booked(t,lang);
  const before=structuredClone(snapshot());
  const response=await send(objection);
  assert.equal(c.state,'review');
  assert.equal(c.disputed,true);
  assert.equal(response.length,1);
  assert.equal(c.reviewReason,'Customer disputed a verified action');
  assert.equal(c.proposal,null);
  await send('yes');
  assert.equal(c.state,'review');
  assert.equal(c.operations.length,1);
  assert.equal(c.operations[0].phase,'verified');
  assert.deepEqual(snapshot(),before);
});

test('thanks and duplicate confirmation stay resolved, and STOP keeps priority',async t=>{
  const {c,send,snapshot}=await booked(t);
  await send('Thank you');await send('yes');
  assert.equal(c.state,'resolved');assert.ok(!c.disputed);assert.equal(snapshot().timeline.length,1);
  await send('STOP. I wanted evening, not morning.');
  assert.equal(c.state,'stopped');assert.ok(!c.disputed);
  assert.deepEqual(c.operations.map(op=>op.action),['reattempt','opt_out']);
});
