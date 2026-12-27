import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {Store} from '../src/store.js';
import {Desk} from '../src/agent.js';
import {configuredCalls} from '../src/voice.js';
import {createProviders} from '../src/providers.js';
import {configuredInterpreter,Interpreter} from '../src/interpret.js';
import {sample} from '../src/demo.js';
import {detail,report} from '../src/operations.js';
import {CallSession} from '../public/call-session.js';
import {gallery,steps} from '../public/studio.js';
import {Previews} from '../src/preview.js';

const startTime=Date.parse('2026-12-22T10:00:00+05:30');
const env={PROVIDER_DEMO_ENABLED:'true',AI_PROVIDER:'gemini',AI_MODEL:'fixture',GEMINI_API_KEY:'fixture-model-key',
  ELEVENLABS_VOICE_ID:'fixtureVoiceId',ELEVENLABS_API_KEY:'fixture-voice-key',GEMINI_DAILY_CALLS:'999',
  SPEECH_DAILY_CHARACTERS:'50000',VOICE_ENABLED:'true'};
function create(t) {
  let now=startTime;
  const store=new Store(),ai=configuredInterpreter(env);
  t.after(()=>store.db.close());
  const desk=new Desk(store,{now:()=>now,ai});
  desk.providers=createProviders(store,env);
  const row={...sample(501,'CUSTOMER_NOT_REACHABLE','en',now),brand:'Mango Market',attempt_no:1};
  const c=desk.ingest(row);c.synthetic=true;c.scenario='voice';
  const invite=()=>desk.voice.simulate(c.id,'voice-invite');
  const send=body=>desk.voice.calls.request(c,body);
  const start=(extra={})=>send({action:'start',lang:'en',providers:true,revision:c.messages.length,...extra});
  const info=()=>detail(c,now,desk);
  const advance=async ms=>{now+=ms;await desk.tick();};
  return {c,desk,ai,store,invite,send,start,info,advance};
}

test('the ₹0 runtime cannot allocate credits or initiate external requests despite large caps and saved settings',async t=>{
  const spy=t.mock.method(globalThis,'fetch',async()=>{throw new Error('Unexpected network access');});
  const {desk,c,ai,store,start,send}=create(t);
  assert.equal(desk.providers.cacheOnly,true);
  for (const name of ['gemini','speech']) assert.equal(await desk.providers.allowance.reserve(name,1),false);
  assert.equal(ai.apiKey,'');
  assert.deepEqual(await ai.classify('After work please','en'),{state:'skipped'});
  assert.deepEqual(await ai.batch([{text:'after work',lang:'en'},{text:'after lunch',lang:'en'}]),{state:'skipped'});
  const f=await start();
  const base={session:f.session,step:f.step};
  assert.equal((await send({...base,action:'speech'})).state,'browser');
  await send({...base,action:'turn',text:'Can you bring it after work?',source:'microphone',confidence:.93});
  assert.equal(c.operations.length,0);assert.equal(c.speechCalls||0,0);assert.equal(c.modelCalls||0,0);
  assert.equal(store.get('usage:providers'),undefined);
  assert.equal(spy.mock.callCount(),0);
});

test('the legacy voice flag and a complete consent fixture cannot attach a real Twilio client',async()=>{
  const legacy={...env,TWILIO_ACCOUNT_SID:'AC'+'0'.repeat(32),TWILIO_AUTH_TOKEN:'test-only',
    PUBLIC_ORIGIN:'https://relay.invalid',TWILIO_FROM:'+12025550101',
    VOICE_CONSENTS:JSON.stringify({fixture:{to:'+12025550102',consentId:'fixture',validUntil:'2099-01-01'}})};
  assert.equal(await configuredCalls(legacy,'fixture'),null);
});

test('existing exact Gemini and speech cache hits work without generating new content and expire safely',async t=>{
  const {ai,desk,store,c,start,send}=create(t);
  const {cache}=desk.providers;
  let now=startTime;
  cache.now=()=>now;
  const mock=new Interpreter({provider:'gemini',model:'fixture',apiKey:'unused',request:async()=>Response.json({
    candidates:[{content:{parts:[{text:'{"topic":"reattempt","slot":"evening"}'}]}}]})});
  const question='Could your rider try once I get off work?';
  await mock.classify(question,'en',{},{cache});
  const found=await ai.classify(question,'en',{},{cache});
  assert.equal(found.cached,true);assert.equal(found.slot,'evening');
  assert.equal((await ai.classify(question,'hi',{},{cache})).state,'skipped');
  const f=await start();
  const clip={audio:Buffer.alloc(150).toString('base64'),state:'ready',times:[]};
  await cache.run('speech',[env.ELEVENLABS_VOICE_ID,'eleven_flash_v2_5',f.language,f.prompt],async()=>clip);
  const cached=await send({action:'speech',session:f.session,step:f.step});
  assert.equal(cached.cached,true);assert.equal(cached.audio,clip.audio);
  assert.equal(c.speechHits,1);assert.equal(c.speechCalls||0,0);
  now+=86400001;
  assert.equal((await ai.classify(question,'en',{},{cache})).state,'skipped');
  const repeat=await send({action:'turn',source:'text',text:'repeat',session:f.session,step:f.step});
  assert.equal((await send({action:'speech',session:f.session,step:repeat.step})).state,'browser');
  assert.equal(store.get('usage:providers'),undefined);
});

test('legacy live benchmark command refuses to run before any provider can be used',()=>{
  const path=fileURLToPath(new URL('../scripts/holdout.js',import.meta.url));
  const r=spawnSync(process.execPath,[path,'--live'],{env,encoding:'utf8',windowsHide:true,timeout:10000});
  assert.equal(r.status,1);assert.match(r.stderr,/Live provider requests are disabled/);
  assert.equal(r.stdout,'');
});

test('one simulated no-reply reminder can be answered once and verified, never counted as a telephone call',async t=>{
  const {invite,desk,c,start,send,info,advance}=create(t);
  const attempts=await Promise.allSettled([invite(),invite()]);
  assert.equal(attempts.filter(a=>a.status==='fulfilled').length,1);
  assert.equal(info().voice.stage,'offered');assert.equal(info().mayCall,false);
  assert.equal(c.messages.length,1);assert.equal(desk.voice.provider,null);
  await assert.rejects(start(),{status:409});
  await assert.rejects(desk.voice.simulate(c.id,'voice-demo'),{status:409});
  const f=await start({reminder:true});
  assert.equal(info().voice.stage,'answered');
  await assert.rejects(start({reminder:true}),{status:409});
  const proposal=await send({action:'turn',source:'text',text:'tomorrow evening',session:f.session,step:f.step});
  assert.equal(proposal.kind,'confirm');assert.equal(c.operations.length,0);
  const done=await send({action:'key',digit:'1',session:f.session,step:proposal.step});
  assert.equal(done.receipt.phase,'verified');
  await send({action:'end',session:f.session,step:done.step});
  await advance(120*60000);
  assert.equal(c.events.filter(e=>e.label.includes('reminder offered')).length,1);
  assert.equal(c.events.filter(e=>e.label==='Single reminder sent').length,0);
  assert.equal(desk.client('demo').snapshot(c.awb).timeline.length,1);
  assert.equal(report([c],startTime,desk).voiceCalls,0);
});

test('a missed or expired reminder is handed off exactly once without recording a refusal',async t=>{
  for (const wait of [false,true]) {
    const {c,desk,invite,advance,start}=create(t);
    await invite();
    if (wait) await advance(180000);
    else await desk.voice.simulate(c.id,'voice-miss');
    await advance(120*60000);
    assert.equal(c.state,'review');assert.equal(c.outcome,'no_reply');
    assert.equal(c.messages.length,1);assert.equal(c.operations.length,0);
    assert.equal(c.events.filter(e=>e.label.startsWith('No answer')).length,1);
    await assert.rejects(start({reminder:true}),{status:409});
    await assert.rejects(invite(),{status:409});
  }
});

test('no browser reminder for an answered chat, opted-out contact, real case, evaluator or non-voice scenario',async t=>{
  for (const event of ['chat','STOP','real','eval','other','timer','takeover']) {
    const {invite,desk,c,advance}=create(t);
    if (event==='chat') await desk.receive(c.id,'tomorrow morning');
    if (event==='STOP') await desk.receive(c.id,'STOP');
    if (event==='real') c.synthetic=false;
    if (event==='eval') c.evalOpened=true;
    if (event==='other') c.scenario='gemini';
    if (event==='timer') await advance(61*60000);
    if (event==='takeover') await desk.ops(c.id,'take','Operator');
    await assert.rejects(invite(),{status:409});
    assert.equal(c.voice,undefined);
  }
});

test('a stale invitation cannot open the mic after chat, STOP, timeout, an active handler or policy change',async t=>{
  for (const event of ['chat','STOP','timer','takeover','policy']) {
    const {invite,desk,c,info,advance,send}=create(t);
    await invite();
    if (event==='chat') await desk.receive(c.id,'tomorrow morning');
    if (event==='STOP') await desk.receive(c.id,'STOP');
    if (event==='timer') await advance(180001);
    if (event==='takeover') await desk.ops(c.id,'take','Operator');
    if (event==='policy') await desk.setPolicy('demo',c.brand,{...desk.rules(c),languages:['en']});
    let requested=0;
    const call=new CallSession({api:async(_,body)=>body?send(body):info(),notify(){},env:{}});
    call.enableMic=()=>{requested++;};
    await call.start({caseId:c.id,reminder:true,microphone:true,lang:'en',providers:false});
    assert.equal(requested,0,event);assert.equal(call.active,false,event);
    assert.ok(!c.operations.some(o=>o.action!=='opt_out'));
  }
});

test('the gallery identifies the free runtime and the voice scenario presents a single opt-in simulation',async t=>{
  const {info,invite}=create(t);
  const session={demo:true,capabilities:{cacheOnly:true,gemini:true,speech:true},brands:{},
    scenarios:[{id:'voice',title:'Reminder',group:'Voice',note:'Synthetic',lang:'en',brand:'Mango Market',reason:'miss'}]};
  const ctx={session,label:{},esc:String,icon:()=>''};
  assert.match(gallery(ctx),/₹0 demo/);
  assert.match(steps(info(),session,String,ctx.icon),/Simulate no reply/);
  await invite();
  const offered=steps(info(),session,String,ctx.icon);
  assert.doesNotMatch(offered,/Simulate no reply/);
  assert.match(offered,/Answer in browser/);
  assert.match(offered,/No answer/);
});

test('the last preview action can offer a reminder without trapping STOP or enabling more activity',async t=>{
  const pool=new Previews({now:()=>startTime});
  t.after(()=>pool.clean(true));
  const token=await pool.create(),room=pool.rooms.get(token),desk=room.desk;
  const c=desk.ingest({...sample(712,'CUSTOMER_NOT_REACHABLE','en',startTime),brand:'Mango Market'});
  c.synthetic=true;c.scenario='voice';
  const path='/api/cases/'+c.id;
  const match=b=>pool.match('Bearer '+token,null,true,path,b);
  const chat=b=>pool.match('',b,true,'/api/chat',b);
  room.actions=299;
  await match({command:'voice-invite'});
  await desk.voice.simulate(c.id,'voice-invite');
  assert.equal(room.actions,300);
  for (const b of [{command:'voice-invite'},{command:'simulate',text:'yes'},{command:'take',text:'STOP'},
    {command:'simulate',text:'STOP',payment:'start'},{command:'voice-miss',extra:true}])
    await assert.rejects(match(b),{status:429});
  await assert.rejects(chat({id:c.id,ticket:c.ticket,text:'STOP',payment:'success'}),{status:429});
  assert.equal(await chat({id:c.id,ticket:c.ticket,text:'STOP'}),desk);
  assert.equal(await match({command:'voice-miss'}),desk);
  assert.equal(await match({command:'simulate',text:'STOP'}),desk);
  await desk.receive(c.id,'STOP');
  assert.equal(c.state,'stopped');assert.equal(room.actions,300);
  assert.deepEqual(c.operations.map(o=>o.action),['opt_out']);
  await assert.rejects(match({command:'simulate',text:'STOP'}),{status:429});
});
