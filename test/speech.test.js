import test from 'node:test';
import assert from 'node:assert/strict';
import {Desk} from '../src/agent.js';
import {Store} from '../src/store.js';
import {sample} from '../src/demo.js';
import {createProviders} from '../src/providers.js';
import {voiceView} from '../src/voice.js';
import {report} from '../src/operations.js';
import {transcript} from '../public/playback.js';

const now=Date.parse('2026-12-22T05:00:00Z');
const env={PROVIDER_DEMO_ENABLED:'true',ELEVENLABS_API_KEY:'fixture-only',ELEVENLABS_VOICE_ID:'synthetic12345',
  ELEVENLABS_MODEL_ID:'eleven_flash_v2_5',SPEECH_DAILY_CHARACTERS:5000,SPEECH_ROOM_CHARACTERS:3500};
const audio=Buffer.alloc(150,7).toString('base64');
function response(text) {
  const characters=Array.from(text);
  return Response.json({audio_base64:audio,alignment:{characters,character_start_times_seconds:characters.map((_,i)=>i/15)}},
    {headers:{'character-cost':'104'}});
}
function fixture(t,options={},handler=response) {
  const store=new Store();t.after(()=>store.db.close());
  const desk=new Desk(store,{now:()=>now});
  const calls=[];
  desk.providers=createProviders(store,{...env,...options},async(url,init)=>{
    const body=JSON.parse(init.body);
    calls.push({url,body});
    return handler(body.text);
  });
  let index=0;
  async function open(lang='en',scenario='voice'){
    const c=desk.ingest(sample(++index,'CUSTOMER_NOT_REACHABLE',lang,now));
    c.scenario=scenario;
    await desk.voice.simulate(c.id,'voice-demo');
    return c;
  }
  return {desk,calls,open,speech:(c,step=c.voice.step)=>desk.providers.speech(desk,c,step,desk)};
}
test('English, Hindi, Hinglish and Tamil reminders and confirmations use only fixed menu text',async t=>{
  const {desk,open,speech,calls}=fixture(t);
  const prompts=new Set();
  for (const [lang,code] of [['en','en'],['hi','hi'],['hinglish','hi'],['ta','ta']]) {
    const c=await open(lang),view=voiceView(c);prompts.add(view.prompt);
    let result=await speech(c);
    assert.equal(result.state,'ready');
    assert.equal(result.times.length,Array.from(view.prompt).length);
    assert.equal(result.credits,104);
    const call=calls.at(-1);
    assert.equal(call.body.language_code,code);assert.equal(call.body.text,view.prompt);
    assert.deepEqual(Object.keys(call.body).sort(),['language_code','model_id','text']);
    assert.ok(call.url.includes('with-timestamps'));
    for (const value of [c.brand,c.awb,c.ndr,c.id,c.ticket,c.contact,c.city,env.ELEVENLABS_API_KEY])
      assert.ok(!JSON.stringify(call).includes(value));
    const html=transcript(view,x=>x);assert.ok(html.includes('data-point="0"'));
    await desk.voice.simulate(c.id,'voice-key','2',1);
    assert.equal(c.voice.stage,'confirm');assert.equal(c.operations.length,0);
    await assert.rejects(()=>speech(c,1),e=>e.status===409);
    result=await speech(c);assert.equal(result.state,'ready');
    assert.notEqual(calls.at(-1).body.text,view.prompt);
    await desk.voice.simulate(c.id,'voice-key','1',2);
    assert.equal(c.operations.length,1);assert.equal(c.operations[0].phase,'verified');
    await assert.rejects(()=>speech(c),e=>e.status===409);
  }
  assert.equal(prompts.size,4);assert.equal(calls.length,8);
});
test('same-step playback coalesces across cases, caches generic audio and tracks only one billable attempt',async t=>{
  const {desk,open,speech,calls}=fixture(t);
  const first=await open(),second=await open();
  const values=await Promise.all([speech(first),speech(second)]);
  const cached=await speech(first);
  assert.equal(values.filter(v=>v.cached).length,1);assert.equal(cached.cached,true);
  assert.equal(calls.length,1);
  const s=report([first,second],now,desk).usage;
  assert.equal(s.speechCalls,1);assert.equal(s.speechHits,2);assert.equal(s.credits,104);
  assert.equal(s.characters,Array.from(voiceView(first).prompt).length);
  assert.ok(!JSON.stringify(first).includes(audio));
});
test('room eligibility, unavailable provider, malformed audio and quotas all preserve keypad fallback',async t=>{
  for (const [options,handler,status,count] of [
    [{PROVIDER_DEMO_ENABLED:'false'},undefined,'browser',0],
    [{ELEVENLABS_API_KEY:''},undefined,'browser',0],
    [{ELEVENLABS_VOICE_ID:''},undefined,'browser',0],
    [{SPEECH_DAILY_CHARACTERS:'1'},undefined,'limited',0],
    [{},()=>new Response('private provider data',{status:429}),'unavailable',1],
    [{},()=>Response.json({audio_base64:'<invalid>'}),'unavailable',1]
  ]) {
    const {desk,open,speech,calls}=fixture(t,options,handler);
    const c=await open('hi');
    assert.equal((await speech(c)).state,status);assert.equal(calls.length,count);
    assert.ok(!JSON.stringify(c).includes('private provider data'));
    await desk.voice.simulate(c.id,'voice-key','0',1);assert.equal(c.state,'review');
  }
  const {open,speech,calls}=fixture(t);
  const c=await open('ta','recovery');assert.equal((await speech(c)).state,'browser');
  c.evalOpened=true;await assert.rejects(()=>speech(c),e=>e.status===409);assert.equal(calls.length,0);
});
test('STOP while speech is in flight discards audio and suppresses later chat',async t=>{
  const started=Promise.withResolvers(),finish=Promise.withResolvers();
  const {desk,open,speech}=fixture(t,{},async text=>{started.resolve();await finish.promise;return response(text);});
  const c=await open();
  const pending=speech(c);await started.promise;
  await desk.receive(c.id,'STOP');finish.resolve();
  await assert.rejects(()=>pending,e=>e.status===409);
  assert.equal(c.state,'stopped');assert.deepEqual(await desk.receive(c.id,'hello'),[]);
  assert.deepEqual(c.operations.map(o=>o.action),['opt_out']);
});
test('chat interrupts the keypad and a stale confirmation cannot commit an earlier selection',async t=>{
  const {desk,open,speech}=fixture(t);
  const c=await open();await desk.voice.simulate(c.id,'voice-key','2',1);
  await desk.receive(c.id,'tomorrow evening');
  assert.equal(c.voice.stage,'ended');assert.equal(c.proposal.payload.slot,'evening');
  await assert.rejects(()=>speech(c),e=>e.status===409);
  await assert.rejects(()=>desk.voice.simulate(c.id,'voice-key','1',2),e=>e.status===409);
  assert.equal(c.operations.length,0);await desk.receive(c.id,'yes');
  assert.equal(c.operations[0].payload.slot,'evening');
});
