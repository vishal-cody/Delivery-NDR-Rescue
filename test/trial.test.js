import test from 'node:test';
import assert from 'node:assert/strict';
import {TrialRehearsal} from '../scripts/trial-fixture.js';

function setup(t,opt) {
  const sim=new TrialRehearsal(opt);
  t.after(()=>sim.close());
  return sim;
}
const speech=(SpeechResult,Confidence='0.92')=>({SpeechResult,Confidence});
const key=Digits=>({Digits});
const noOrder=x=>assert.deepEqual(x.c.operations.filter(o=>o.action!=='opt_out'),[]);
const clip=xml=>xml.match(/<Play>([^<]+)<\/Play>/)?.[1];

test('local Gather uses speech and single digits, fixed origin, a fresh action and no network client',async t=>{
  const x=setup(t);
  const initial=await x.send();
  assert.match(initial,/<Gather input="dtmf speech".*method="POST" numDigits="1".*actionOnEmptyResult="true"/);
  assert.ok(initial.includes('action="'+x.next+'"'));
  assert.equal(new URL(x.next).origin,'https://relay.invalid');
  assert.match(initial,/<Say [^>]*>.*<Hangup\/>/);
  assert.doesNotMatch(initial,/<(?:Stream|ConversationRelay|Record|Dial|Pay|Redirect)\b/);
  assert.equal(x.desk.voice.provider,null);
  assert.equal(x.desk.providers.cacheOnly,true);
  assert.equal(x.desk.store.get('usage:providers'),undefined);
  const first=x.next;
  const b=await x.send(speech('tomorrow evening'));
  assert.notEqual(first,x.next);
  assert.ok(b.includes('action="'+x.next+'"'));
  assert.match(b,/confirm, press 1/i);
  assert.equal(x.frame.kind,'confirm');noOrder(x);
});

test('cross-session, misbound, tampered, unsigned and status-only packets cannot change a proposal',async t=>{
  const x=setup(t),other=setup(t);
  await x.send();await other.send();
  await x.send(speech('tomorrow morning'));
  const p=x.packet(key('1'));
  for (const bad of [{...p,signature:''},{...p,url:other.next},{...p,params:{...p.params,Digits:'2'}},
      x.packet({CallSid:'CA'+'e'.repeat(32)}),x.packet({AccountSid:'AC'+'d'.repeat(32)}),
      other.packet(key('1'),x.next),x.packet({CallStatus:'completed'}),x.packet({SpeechResult:'a'.repeat(421)})]) {
    await assert.rejects(x.post(bad),{status:403});
  }
  noOrder(x);
  assert.equal(x.next,p.url);
  const stale=x.packet(key('1'));
  await x.send(speech('actually the day after tomorrow evening'));
  await assert.rejects(x.post(stale),{status:409});
  const confirm=x.packet(key('1'));
  const [accepted,duplicate]=await Promise.allSettled([x.post(confirm),x.post(confirm)]);
  assert.equal(accepted.status,'fulfilled');
  assert.equal(duplicate.reason.status,409);
  assert.equal(x.frame.receipt.phase,'verified');
  assert.equal(x.frame.receipt.slot,'evening');
  assert.equal(x.frame.receipt.date,'2026-12-24');
  assert.equal(x.snapshot().timeline.length,1);
  assert.doesNotMatch(accepted.value,/<Gather/);
});

test('uncertain, mixed or missing recognition cannot approve a booking, then DTMF can',async t=>{
  const x=setup(t);
  await x.send();await x.send(speech('tomorrow afternoon'));
  for (const fields of [{SpeechResult:'yes'},speech('yes','not a number'),speech('yes','0.72'),
      speech('yes','1.05'),{...key('1'),...speech('no')},key('11')]) {
    const xml=await x.send(fields);
    assert.match(xml,/Please try again/);noOrder(x);
  }
  await x.send(key('1'));
  assert.equal(x.frame.receipt.slot,'afternoon');
  assert.equal(x.snapshot().timeline.length,1);
});

test('keypad only selects a date and window, requires a separate confirmation and offers human help',async t=>{
  const x=setup(t);
  await x.send();await x.send(key('2'));await x.send(key('3'));
  assert.equal(x.frame.kind,'confirm');noOrder(x);
  await x.send(key('1'));
  assert.equal(x.frame.receipt.slot,'evening');
  const other=setup(t);
  await other.send();
  const xml=await other.send(key('0'));
  assert.equal(other.c.state,'review');
  assert.doesNotMatch(xml,/<Gather/);noOrder(other);
});

test('STOP wins over low confidence, and a delayed opt-out wins over stale confirmation or takeover',async t=>{
  for (const fields of [key('9'),speech('STOP','0.1'),speech('स्टॉप','0.03'),speech('ஸ்டாப்','0')]) {
    const x=setup(t);await x.send();
    const opt=x.packet(fields);
    await x.send(speech('tomorrow evening'));
    const old=x.packet(key('1'));
    await x.desk.ops(x.c.id,'take','Test desk');
    const xml=await x.post(opt);
    assert.equal(x.c.state,'stopped');
    assert.doesNotMatch(xml,/<Gather|<Say|<Play/);
    assert.deepEqual(x.c.operations.map(o=>o.action),['opt_out']);
    await assert.rejects(x.post(old),{status:409});
  }
});

test('privacy and payment gates redirect to chat without capturing details or disclosing a shipment',async t=>{
  for (const scenario of ['address','advance','delivery']) {
    const x=setup(t,{scenario,silentFixture:true});
    let xml=await x.send();
    if (scenario==='delivery') xml=await x.send(speech('I need to correct my address'));
    assert.match(xml,/private chat/);
    assert.doesNotMatch(xml,/<Gather|<Play|DLV\d|Mango Market|Asha Studio/);
    assert.equal(x.desk.voice.calls.active(x.c),false);
    noOrder(x);
  }
});

test('Play accepts only the current cached silent fixture and expires on step change, takeover or time',async t=>{
  let now=Date.parse('2026-12-22T04:30:00Z');
  const x=setup(t,{silentFixture:true,now:()=>now});
  const initial=await x.send();
  const url=clip(initial);
  assert.match(url,/^https:\/\/relay\.invalid\/[a-f0-9-]{36}\.mp3$/);
  assert.ok(!initial.includes(x.c.awb)&&!initial.includes(x.c.id)&&!initial.includes(x.c.ticket));
  const media=x.media(url);
  assert.equal(media.type,'audio/mpeg');assert.equal(media.body.readUInt32BE(0),0xfffb90c0);
  assert.throws(()=>x.media(url+'?replace=1'),{status:404});
  const next=clip(await x.send(speech('tomorrow evening')));
  assert.notEqual(next,url);
  assert.throws(()=>x.media(url),{status:404});
  now+=30001;assert.throws(()=>x.media(next),{status:404});
  const last=clip(await x.send(speech('repeat')));
  assert.ok(x.media(last));
  await x.desk.ops(x.c.id,'take','Test desk');
  assert.throws(()=>x.media(last),{status:404});
  const xml=await x.send(key('1'));
  assert.doesNotMatch(xml,/<Gather|<Play|<Say/);noOrder(x);
  assert.equal(x.desk.store.get('usage:providers'),undefined);
});

test('silence prompts once and ends politely, without a booking or retry loop',async t=>{
  const x=setup(t);await x.send();
  const once=await x.send({});
  assert.ok(once.includes(x.frame.still));
  const twice=await x.send({});
  assert.ok(twice.includes(x.frame.goodbye));assert.doesNotMatch(twice,/<Gather/);
  assert.equal(x.next,null);noOrder(x);
});

test('the local rehearsal stops by response ten and drops confirmations after ten minutes',async t=>{
  const x=setup(t);await x.send();
  for (let i=1;i<=9;i++) {
    const xml=await x.send(speech('repeat'));
    assert.equal(xml.includes('<Gather'),i<9);
  }
  assert.equal(x.hops,10);assert.equal(x.next,null);noOrder(x);
  let now=Date.parse('2026-12-22T04:30:00Z');
  const y=setup(t,{now:()=>now});
  await y.send();await y.send(speech('tomorrow morning'));now+=600001;
  const expired=await y.send(key('1'));
  assert.doesNotMatch(expired,/<Gather|<Play|<Say/);noOrder(y);
});
