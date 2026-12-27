// One reproducible local walkthrough. The .invalid hosts are never fetched.
import assert from 'node:assert/strict';
import {TrialRehearsal} from './trial-fixture.js';

console.log('Relay · local TwiML rehearsal · synthetic inputs only · ₹0');
let slowest=0;
for (const [lang,offer,edit,confirm] of [
  ['en','Tomorrow afternoon','Actually, the day after tomorrow in the evening','Yes, I confirm'],
  ['hi','कल सुबह','नहीं, परसों शाम में कर देना।','हाँ कन्फर्म कर दो।'],
  ['hinglish','Kal subah','Parso shaam ko','Haan ji, kar do'],
  ['ta','நாளை காலை','நாளை மறுநாள் மாலை','ஆம் சரி']
]) {
  const trial=new TrialRehearsal({lang,silentFixture:lang==='en'});
  const receive=async fields=>{
    const started=performance.now(),xml=await trial.send(fields);
    slowest=Math.max(slowest,performance.now()-started);
    assert.ok(Buffer.byteLength(xml)<65536);
    assert.doesNotMatch(xml,/<(?:Stream|ConversationRelay|Record|Dial|Redirect|Pay)\b/);
    return xml;
  };
  const speech=SpeechResult=>receive({SpeechResult,Confidence:'0.97'});
  try {
    const initial=await receive();
    assert.match(initial,/<Gather input="dtmf speech"/);
    const url=initial.match(/<Play>([^<]+)<\/Play>/)?.[1];
    if (lang==='en') {
      assert.ok(url&&trial.media(url).type==='audio/mpeg'&&trial.media(url).body.length>0);
    } else assert.match(initial,/<Say /);
    await speech(offer);
    if (url) assert.throws(()=>trial.media(url),{status:404});
    const stale=trial.packet({Digits:'1'});
    await speech(edit);
    await assert.rejects(trial.post(stale),{status:409});
    assert.equal(trial.c.operations.length,0);
    const final=lang==='en'?await receive({Digits:'1'}):await speech(confirm);
    assert.doesNotMatch(final,/<Gather/);
    assert.equal(trial.frame.receipt.phase,'verified');
    assert.equal(trial.frame.receipt.date,'2026-12-24');
    assert.equal(trial.frame.receipt.slot,'evening');
    assert.equal(trial.snapshot().timeline.length,1);
    assert.equal(trial.desk.store.get('usage:providers'),undefined);
    console.log(`${lang.padEnd(8)}  corrected window · stale approval rejected · one verified simulated booking`);
  } finally {trial.close();}
}
assert.ok(slowest<5000,'Local response exceeded the 5 second target');
console.log('Gather checked with transcript and keypad fixtures. Play checked with a silent MP3.');
console.log(`Longest in-process response ${Math.ceil(slowest)} ms. No network, phone call or live speech test.`);
