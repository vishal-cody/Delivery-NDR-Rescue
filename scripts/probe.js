import {setTimeout as wait} from 'node:timers/promises';
import assert from 'node:assert/strict';

const origin=process.env.RELAY_TEST_ORIGIN||'http://127.0.0.1:8787';
if (new URL(origin).origin!==origin || !/^https:|^http:\/\/127\.0\.0\.1(:|$)/.test(origin))
  throw new Error('Choose a deployed HTTPS origin or the loopback test server.');
const mode=process.argv[2]||'public';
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
