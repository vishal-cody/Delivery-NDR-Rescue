import {setTimeout as wait} from 'node:timers/promises';
import assert from 'node:assert/strict';

const origin=process.env.RELAY_TEST_ORIGIN||'http://127.0.0.1:8787';
if (new URL(origin).origin!==origin || !/^https:|^http:\/\/127\.0\.0\.1(:|$)/.test(origin))
  throw new Error('Choose a deployed HTTPS origin or the loopback test server.');
const mode=process.argv.slice(2).find(arg=>arg!=='--calls')||'public';
const operator=process.env.OPS_TOKEN;
if (mode!=='public' && !operator) throw new Error('Private container check needs its generated operator token.');
const call=async(path,token,body,expected=200)=>{
  const res=await fetch(origin+path,{redirect:'error',signal:AbortSignal.timeout(90000),
    headers:{'Content-Type':'application/json','X-Relay-Client':'desk',...(body?{Origin:origin}:{}),
      ...(token?{Authorization:'Bearer '+token}:{})},
    method:body?'POST':'GET',body:body?JSON.stringify(body):undefined});
  assert.equal(res.status,expected,'Unexpected HTTP '+res.status+' at '+path.split('/').slice(0,3).join('/'));
  return res.json();
};
let healthy=false;
for (let i=0;i<40;i++) {
  try {if ((await call('/healthz')).ok) {healthy=true;break;}} catch {}
  await wait(1000);
}
assert.ok(healthy,'Health check did not pass');
assert.equal((await call('/api/desk',null,null,401)).preview,true);
await call('/api/eval/conversations',null,{},400);
if (mode==='restored') {
  const main=await call('/api/desk',operator);
  assert.equal(main.health.storage,'PostgreSQL');
  const history=await call('/api/operations',operator);
  assert.ok(history.operations.some(o=>o.retries===1&&o.phase==='verified'&&o.action==='reattempt'));
  console.log('Container restart restored the verified receipt from PostgreSQL.');
} else {
  const {token}=await call('/api/preview',null,{});
  const trial=await call('/api/desk',token);
  assert.equal(trial.preview,true);assert.equal(trial.stats.total,36);
  if (process.argv.includes('--calls')) {
    // HTTP rehearsal of transcript input. No microphone, model or speech credits.
    const {id}=await call('/api/demo',token,{scenario:'repeat',lang:'en'});
    const path='/api/cases/'+id,route=path+'/call';
    const details=()=>call(path,token);
    const active=await details();
    assert.equal(active.mayTalk,true);
    let f=await call(route,token,{action:'start',lang:'en',revision:active.messages.length,providers:false});
    assert.ok(f.payment.locked&&!f.canSpeak);
    const body=x=>({...x,step:f.step,session:f.session});
    const next=async x=>f=await call(route,token,body(x));
    const turn=text=>next({action:'turn',text,source:'microphone',confidence:.94});
    const pay=payment=>next({action:'payment',payment,version:f.payment.version});
    const [first,last]=trial.dates.slice(-2);
    await turn(first+' evening');
    assert.equal(f.kind,'payment');
    await pay('start');await pay('failed');assert.ok(f.payment.locked);
    await pay('start');await pay('success');assert.equal(f.kind,'confirm');
    const stale=body({action:'key',digit:'1'});
    await turn('actually '+last+' morning');
    assert.equal(f.kind,'confirm');assert.match(f.prompt,/morning/);
    await call(route,token,stale,409);
    assert.equal((await details()).operations.length,0);
    const yes=body({action:'key',digit:'1'});
    f=await call(route,token,yes);
    assert.equal(f.kind,'verified');assert.equal(f.receipt.date,last);
    assert.equal(f.receipt.slot,'morning');assert.equal(f.receipt.phase,'verified');
    await call(route,token,yes,409);
    assert.equal((await details()).operations.length,1);
    await next({action:'end',reason:'hangup'});
    console.log('Call API verified. Simulation only. Failed payment, retry, correction and one verified booking. Stale and duplicate confirmations rejected.');
    if (trial.capabilities?.cacheOnly) {
      const reminder=async()=>{
        const {id}=await call('/api/demo',token,{scenario:'voice',lang:'hi'});
        const path='/api/cases/'+id;
        const invite=await call(path,token,{command:'voice-invite'});
        assert.equal(invite.voice.stage,'offered');
        assert.equal(invite.messages.length,1);
        await call(path,token,{command:'voice-invite'},409);
        return path;
      };
      const missed=await call(await reminder(),token,{command:'voice-miss'});
      assert.equal(missed.state,'review');assert.equal(missed.operations.length,0);
      const silence=await reminder();
      const stop=await call(silence,token,{command:'simulate',text:'STOP'});
      assert.equal(stop.state,'stopped');
      const accept={action:'start',lang:'hi',revision:1,providers:false,reminder:true};
      await call(silence+'/call',token,accept,409);
      const pathToCase=await reminder(),target=pathToCase+'/call';
      const start=await call(target,token,accept);
      assert.equal(start.kind,'intro');assert.equal(start.canSpeak,false);
      const revised=await call(target,token,{action:'turn',session:start.session,step:start.step,source:'text',text:last+' शाम'});
      assert.equal(revised.kind,'confirm');
      const done=await call(target,token,{action:'key',session:start.session,step:revised.step,digit:'1'});
      assert.equal(done.receipt.phase,'verified');assert.equal(done.receipt.date,last);
      assert.equal(done.receipt.slot,'evening');
      await call(target,token,{action:'end',session:start.session,step:done.step});
      assert.equal((await call(pathToCase,token)).operations.length,1);
      assert.equal((await call('/api/desk',token)).stats.voiceCalls,0);
      console.log('Browser reminders verified. No second reminder, missed case sent to desk, STOP honored, Hindi booking confirmed. Zero telephone calls.');
    }
  }
  const suite=await call('/api/lab/run',token,{suite:'challenges'});
  assert.equal(suite.passed,suite.total);assert.ok(suite.passed>=60);
  if (mode==='public') {
    const pilot=await call('/api/lab/run',token,{suite:'pilot'});
    assert.equal(pilot.total,300);
    assert.equal(pilot.passed,pilot.total);
    assert.equal(pilot.rejected,pilot.badPins);
    console.log('Strict replay',pilot.passed+'/'+pilot.total,'challenges',suite.passed+'/'+suite.total);
  }
  const auth=mode==='public'?token:operator;
  const {id}=await call('/api/demo',auth,{reason:'CUSTOMER_NOT_REACHABLE',lang:'hi',drop:true,pause:true});
  const run=body=>call('/api/cases/'+id,auth,body);
  await run({command:'voice-demo'});
  const c=await run({command:'voice-key',text:'3',step:1});
  assert.ok(c.voice.active);assert.equal(c.operations.length,0);
  const pending=await run({command:'voice-key',text:'1',step:2});
  assert.equal(pending.operations[0].phase,'unverified');
  const result=await run({command:'reconcile',owner:'Verification'});
  assert.equal(result.state,'resolved');
  assert.equal(result.operations.length,1);
  assert.equal(result.operations[0].phase,'verified');
  assert.equal(result.operations[0].key,pending.operations[0].key);
  assert.equal(result.operations[0].retries,1);
  const inspection=await run({command:'inspect',owner:'Verification'});
  assert.equal(inspection.inspection.result,'matched');
  const chat=await call('/api/chat',null,{id,ticket:c.ticket});
  assert.equal(chat.state,'resolved');
  console.log('Healthy service. Evaluator enabled. Private demo, replay, voice, write recovery and chat verified.');
}
