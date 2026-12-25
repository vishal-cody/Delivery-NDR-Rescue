import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Desk} from '../src/agent.js';
import {Store} from '../src/store.js';
import {sample} from '../src/demo.js';
import {schedule} from '../src/understand.js';

const now=Date.parse('2026-12-22T09:00:00+05:30');
function example(t,reason='CUSTOMER_NOT_REACHABLE',lang='en') {
  const store=new Store(), desk=new Desk(store,{now:()=>now});
  t.after(()=>store.db.close());
  const c=desk.ingest(sample(0,reason,lang,now));
  return {desk,c,send:text=>desk.receive(c.id,text)};
}

test('cash on arrival is distinct from paying electronically',async t=>{
  for (const text of ['I will pay on delivery','I want to pay in cash, not online','Cash ready hai','Please keep it COD','मैं नकद दूंगा','கையில் பணம் தருகிறேன்']) {
    const {c,send}=example(t,'COD_NOT_READY');
    await send('UPI please');
    await send(text);await send('yes');
    assert.equal(c.operations.length,0,text);
    assert.ok(!c.proposal,text);
    await send('tomorrow morning');
    assert.equal(c.proposal.action,'reattempt');
  }
});

test('opt-out paraphrases block contact after acknowledgement',async t=>{
  for (const text of ['Do not send me any more messages','Please remove me from your list','Messages mat bhejo','कृपया मुझे मैसेज न भेजें','இனி எனக்கு செய்திகள் அனுப்ப வேண்டாம்','Don’t contact me again','STOP now']) {
    const {c,send}=example(t);
    assert.equal((await send(text)).length,1);
    assert.equal(c.state,'stopped',text);
    assert.equal(c.operations[0].action,'opt_out',text);
    assert.equal((await send('yes')).length,0);
  }
});

test('corrections supersede the previous day or slot and always need renewed consent',async t=>{
  for (const [correction,date,slot] of [
    ['kal subah nahi, shaam ko','2026-12-23','evening'],
    ['कल सुबह नहीं, शाम को','2026-12-23','evening'],
    ['காலை வேண்டாம், மாலை வரவும்','2026-12-23','evening'],
    ['Not morning, please come in the afternoon','2026-12-23','afternoon'],
    ['evening instead of morning','2026-12-23','evening'],
    ['kal shaam nahi, parso subah','2026-12-24','morning'],
    ['not tomorrow, day after tomorrow evening','2026-12-24','evening'],
    ['Actually today afternoon','2026-12-22','afternoon']
  ]) {
    const {c,send}=example(t);
    await send('tomorrow morning');
    await send(correction);
    assert.equal(c.operations.length,0);
    assert.equal(c.proposal?.payload.slot,slot,correction);
    assert.equal(c.proposal?.payload.date,date,correction);
    await send('yes');
    assert.equal(c.operations.length,1);
    assert.equal(c.operations[0].payload.slot,slot);
  }
});
test('unsure or conflicting messages remove the old suggestion',async t=>{
  for (const text of ['morning or evening','not tomorrow','I am not sure','kal ya parso','कल सुबह नहीं','do not book yet','cancel the reschedule']) {
    const {c,send}=example(t);
    await send('tomorrow morning'); await send(text);await send('yes');
    assert.equal(c.operations.length,0,text);
    assert.ok(!c.proposal,text);
  }
});
test('clock requests suggest a supported slot without promising an exact hour',async t=>{
  for (const [text,expected] of [['tomorrow after 6 pm','evening'],['Tomorrow 10:30 AM','morning'],['kal 2pm','afternoon'],['tomorrow at 18:00','evening']]) {
    const {send,c}=example(t);
    await send(text);
    assert.equal(c.proposal?.payload.slot,expected,text);
    assert.ok(!c.operations.length);
    assert.ok(!c.messages.at(-1).text.includes('6 pm'));
  }
  for (const time of ['3 am','11 pm','25:60','after 6']) assert.ok(!schedule(time,now).slot);
});
test('flat-only correction preserves the verified street and landmark',async t=>{
  const {c,send}=example(t,'ADDRESS_ISSUE');
  await send('Flat 12, River Road, near Central Park, PIN 400021');
  await send('Actually flat 15, everything else same');
  assert.equal(c.proposal.payload.line1,'Flat 15, River Road');
  await send('Yes');
  assert.deepEqual(c.operations[0].payload,{line1:'Flat 15, River Road',landmark:'Central Park',pincode:'400021',city:'Mumbai'});
});
test('rejecting a PIN correction invalidates the original proposal',async t=>{
  const {c,send}=example(t,'ADDRESS_ISSUE');
  await send('House 23, Market Road, landmark library, 400021');
  await send('Sorry the PIN is 999999');
  assert.equal(c.asking,'pincode');
  await send('yes');
  assert.equal(c.operations.length,0);
  await send('400052');
  assert.equal(c.proposal?.payload.pincode,'400052');
  assert.equal(c.proposal?.payload.line1,'House 23, Market Road');
});
test('a correction after a verified write goes to a human without a second dispatch',async t=>{
  const {send,c}=example(t);
  await send('tomorrow morning');await send('yes');await send('Can you come in the evening instead?');
  assert.equal(c.operations.length,1);assert.equal(c.state,'review');
});
