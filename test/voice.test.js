import {test} from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import twilio from 'twilio';
import {Desk} from '../src/agent.js';
import {Store} from '../src/store.js';
import {sample} from '../src/demo.js';
import {Simulator} from '../src/tms.js';
import {configuredCalls,voiceView} from '../src/voice.js';
import {detail,report} from '../src/operations.js';
import {api} from '../src/server.js';

const clock=Date.parse('2026-12-26T09:00:00+05:30'); // Saturday
const sid='CA'+'1'.repeat(32);
const demoSid='AC'+'0'.repeat(32);
function setup(t,language='en',reason='CUSTOMER_NOT_REACHABLE',key='') {
  const store=new Store();t.after(()=>store.db.close());
  let now=clock;
  const desk=new Desk(store,{now:()=>now,makeClient:()=>new Simulator(store)});
  const tenant=key?desk.connect(key):'demo';
  const c=desk.ingest(sample(0,reason,language,now),tenant);
  const advance=async minutes=>{now+=minutes*60000;await desk.tick();};
  const start=()=>desk.voice.simulate(c.id,'voice-demo');
  const keypress=(digit,step=c.voice.step)=>desk.voice.simulate(c.id,'voice-key',digit,step);
  return {desk,c,store,tenant,start,keypress,advance};
}
async function provider(set,options={}) {
  const {desk,c,tenant}=set;
  const env={
    TWILIO_ACCOUNT_SID:demoSid,TWILIO_AUTH_TOKEN:'fake-token',TWILIO_FROM:'+12025550101',
    PUBLIC_ORIGIN:'https://test.invalid',VOICE_ENABLED:'true',
    VOICE_CONSENTS:JSON.stringify({[c.awb]:{to:'+12025550102',validUntil:new Date(clock+86400000).toISOString(),consentId:'test'}})
  };
  const jobs=[],ended=[];
  const calls=id=>({update:async data=>ended.push({id,data})});
  calls.create=async data=>{
    jobs.push(data);
    if (options.fail) throw new Error('lost response');
    return {sid};
  };
  desk.voice.provider=await configuredCalls({...env,...options.env},tenant,{calls});
  return {jobs,ended,env};
}
test('interactive voice simulator, change choice, no duplicate reschedule or chat reminder',async t=>{
  const {desk,c,advance,keypress,start,store}=setup(t,'ta');
  await start();
  assert.match(voiceView(c).prompt,/டெலிவரி/);
  assert.equal(c.voice.date,'2026-12-28');
  await keypress('1');
  assert.equal(c.operations.length,0);
  const confirm=c.voice.step;
  await keypress('2');
  await keypress('1',confirm); // old callback cannot confirm a withdrawn selection
  assert.equal(c.voice.stage,'menu');
  await keypress('3');
  store.put('drop:'+c.awb,true);
  await keypress('1');
  assert.equal(c.state,'resolved');
  assert.equal(c.operations[0].payload.slot,'evening');
  assert.equal(c.operations[0].phase,'verified');
  assert.equal((await desk.client('demo').read(c.awb)).timeline.length,1);
  await assert.rejects(start,e=>e.status===409);
  await advance(180);
  assert.equal(c.messages.length,2);
  assert.equal(report([c],desk.now()).voiceCalls,0);
});
test('voice return needs explicit confirmation, address cases cannot request a blind retry',async t=>{
  const {c,keypress,start}=setup(t,'hi','ADDRESS_ISSUE');
  await start();
  assert.ok(!voiceView(c).retry);
  await keypress('4');
  assert.equal(c.operations.length,0);assert.match(voiceView(c).prompt,/पुष्टि/);
  await keypress('1');
  assert.equal(c.operations[0].action,'rto');
});
test('voice timeout, STOP, desk, chat interruption and takeover all terminate without another reminder',async t=>{
  for (const mode of ['timeout','9','0','chat','ops']) {
    const {desk,c,start,keypress,advance}=setup(t);
    await start();
    if (mode==='timeout') await advance(4);
    if (mode==='9'||mode==='0') await keypress(mode);
    if (mode==='ops') await desk.ops(c.id,'take','Priya');
    if (mode==='chat') await desk.receive(c.id,'tomorrow');
    await advance(120);
    assert.equal(voiceView(c).active,false);
    assert.equal(c.operations.length,mode==='9'?1:0);
    if (mode==='9') {assert.ok(desk.stopped(c));assert.equal(c.operations[0].action,'opt_out');}
    if (mode==='timeout'||mode==='0') assert.equal(c.state,'review');
    if (mode==='ops') assert.equal(c.state,'human');
    assert.ok(!c.events.some(e=>e.label==='Single reminder sent'));
  }
});
test('live calls require opt-in and a dedicated tenant, exclude evaluator cases and never retry a failed dial',async t=>{
  assert.equal(await configuredCalls({},'demo'),null);
  await assert.rejects(()=>configuredCalls({VOICE_ENABLED:'true'},'demo'));
  for (const mode of ['failed','eval','different','expired','outside']) {
    const set=setup(t,'en','CUSTOMER_NOT_REACHABLE','dedicated');
    const {c,advance}=set;
    if (mode==='eval') c.evalOpened=true;
    const {jobs}=await provider(set,{fail:mode==='failed',env:mode==='expired'?
      {VOICE_CONSENTS:JSON.stringify({[c.awb]:{to:'+12025550102',consentId:'x',validUntil:'2020-01-01'}})}:{}});
    if (mode==='different') c.tenant='other';
    await advance(mode==='outside'?620:61);
    await advance(61);
    assert.equal(jobs.length,mode==='failed'?1:0);
    assert.equal(c.state,'review');
    assert.equal(c.messages.length,mode==='failed'?1:2);
  }
});
test('signed Twilio callbacks bind to a single call and prompt, and acknowledge durable intent before slow TMS',async t=>{
  const set=setup(t,'hinglish','CUSTOMER_NOT_REACHABLE','dedicated');
  const {desk,c,advance,tenant}=set;
  const {jobs,env}=await provider(set);
  await advance(60);
  assert.equal(jobs.length,1);
  const call=jobs[0];
  assert.equal(call.to,'+12025550102');
  const server=api(desk,{token:'private',key:'dedicated'});
  server.listen(0,'127.0.0.1');await once(server,'listening');
  t.after(()=>server.close());
  const hook=async (url,params={},signed=true)=>{
    const body={AccountSid:demoSid,CallSid:sid,...params};
    const signature=signed?twilio.getExpectedTwilioSignature(env.TWILIO_AUTH_TOKEN,url,body):'invalid';
    const res=await fetch('http://127.0.0.1:'+server.address().port+new URL(url).pathname,{
      method:'POST',body:new URLSearchParams(body),headers:{'X-Twilio-Signature':signature}
    });
    return {status:res.status,xml:await res.text()};
  };
  assert.equal((await hook(call.url,{},false)).status,403);
  assert.equal((await hook(call.url,{CallSid:'CA'+'2'.repeat(32)})).status,403);
  const first=await hook(call.url);
  assert.equal(first.status,200);assert.match(first.xml,/Google.hi-IN-Standard-A/);
  const action=xml=>xml.match(/action="([^"]+)"/)[1];
  const second=await hook(action(first.xml),{Digits:'1'});
  await hook(action(first.xml),{Digits:'1'});
  assert.equal(c.operations.length,0);
  const tms=desk.client(tenant), real=tms.write.bind(tms);
  let unblock;
  const wait=new Promise(resolve=>{unblock=resolve;});
  tms.write=async(...args)=>{await wait;return real(...args);};
  try {
    const receipt=await hook(action(second.xml),{Digits:'1'});
    assert.match(receipt.xml,/चैट/);
    assert.equal(c.operations[0].phase,'prepared');
    assert.equal(desk.store.get('case:'+c.id).operations[0].phase,'prepared');
  } finally {unblock();}
  await desk.queue.get(c.contact);
  await hook(action(second.xml),{Digits:'1'});
  await hook(call.statusCallback,{CallStatus:'completed'});
  assert.equal(c.operations[0].phase,'verified');
  assert.equal(c.state,'resolved');
  assert.equal((await tms.read(c.awb)).timeline.length,1);
  assert.equal(report([c],desk.now()).voiceCalls,1);
  const view=JSON.stringify(detail(c,desk.now()));
  for (const secret of [call.to,call.from,sid,c.voice.nonce,env.TWILIO_AUTH_TOKEN]) assert.ok(!view.includes(secret));
});
test('takeover cancels the live call, while a late signed opt-out still blocks all contact',async t=>{
  const set=setup(t,'en','CUSTOMER_NOT_REACHABLE','dedicated');
  const {desk,c,advance}=set;
  const {jobs,env,ended}=await provider(set);
  await advance(60);
  await desk.ops(c.id,'take','Priya');
  assert.equal(ended.length,1);
  const url=jobs[0].url.replace('/menu','/key-1');
  const data={AccountSid:demoSid,CallSid:sid,Digits:'9'};
  const sig=twilio.getExpectedTwilioSignature(env.TWILIO_AUTH_TOKEN,url,data);
  await desk.voice.callback(new URL(url).pathname,['',c.id,c.voice.nonce,'key-1'],sig,data);
  await desk.queue.get(c.contact);
  assert.ok(desk.stopped(c));
  assert.equal(c.operations[0].phase,'verified');
  assert.equal(c.messages.length,1);
});
