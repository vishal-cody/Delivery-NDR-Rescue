import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {Store} from '../src/store.js';
import {Desk} from '../src/agent.js';
import {api} from '../src/server.js';
import {sample} from '../src/demo.js';
import {Simulator} from '../src/tms.js';
import {Interpreter} from '../src/interpret.js';
import {createProviders} from '../src/providers.js';
import {scenario} from '../src/scenarios.js';

async function setup(t) {
  const store=new Store();
  const real=new Simulator(store);
  const now=Date.parse('2026-12-22T03:00:00Z');
  const row={...sample(700,'CUSTOMER_NOT_REACHABLE','en',now),brand:'Asha Studio'};
  real.lookup=async()=>row;
  let models=0,speech=0;
  const ai=new Interpreter({provider:'gemini',model:'mock',apiKey:'mock-gemini-secret',request:async()=>{
    models++;
    return Response.json({candidates:[{content:{parts:[{text:'{"topic":"reattempt","slot":"evening"}'}]}}]});
  }});
  const root=new Desk(store,{now:()=>now,ai,makeClient:()=>real});
  root.providers=createProviders(store,{PROVIDER_DEMO_ENABLED:'true',ELEVENLABS_API_KEY:'mock-eleven-secret',
    ELEVENLABS_VOICE_ID:'voiceIdentifier'},async(url,opts)=>{
    speech++;
    assert.ok(!JSON.parse(opts.body).text.includes('untrusted'));
    return Response.json({audio_base64:Buffer.alloc(150).toString('base64')});
  });
  const server=api(root,{token:'operator',key:'tenant-transport',previews:true,evalOn:true});
  server.listen(0,'127.0.0.1');await once(server,'listening');
  t.after(()=>{server.close();store.db.close();});
  const origin='http://127.0.0.1:'+server.address().port;
  async function request(path,token='',data,status=200){
    const r=await fetch(origin+'/api/'+path,{headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},
      method:data?'POST':'GET',body:JSON.stringify(data)});
    assert.equal(r.status,status,path);
    const raw=await r.text();
    for (const secret of ['mock-eleven-secret','voiceIdentifier','mock-gemini-secret','tenant-transport']) assert.ok(!raw.includes(secret));
    return JSON.parse(raw);
  }
  async function room(){
    const {token}=await request('preview','',{});
    return (path,data,status)=>request(path,token,data,status);
  }
  return {room,root,real,request,row,usage:()=>[models,speech]};
}
test('a ticket can check out only its own simulated case, and never post a real payment instrument',async t=>{
  const {room,root,request}=await setup(t);
  const a=await room(),b=await room();
  const desk=await a('desk');assert.equal(desk.scenarios.length,11);
  await a('demo',{scenario:'unknown'},400);
  const {id}=await a('demo',{scenario:'repeat'});
  const path='cases/'+id,c=await a(path);
  await b(path,undefined,404);await b(path,{command:'checkout',action:'start',version:c.payment.version},404);
  assert.equal(c.attempt,2);assert.equal(c.payment.required,true);
  const chat=(data,status)=>request('chat','',{id,ticket:c.ticket,...data},status);
  await chat({ticket:'no'},404);
  await chat({payment:'start',version:c.payment.version,upi:'untrusted'},400);
  await chat({text:'yes',payment:'start',version:c.payment.version},400);
  const pending=await chat({payment:'start',version:c.payment.version});
  assert.ok(pending.payment.locked);assert.ok(!pending.copilot&&!pending.decisions&&!pending.operations);
  await chat({payment:'success',version:c.payment.version},409);
  await chat({payment:'success',version:pending.payment.version});
  const after=await a(path);
  assert.equal(after.payment.state,'success');assert.equal(after.operations.length,0);
  assert.ok(after.choices.length);assert.ok(!after.payment.locked);
  const proposal=await chat({text:'tomorrow morning'});
  const verified=await chat({text:'yes',revision:proposal.messages.length});
  assert.equal(verified.state,'resolved');
  const check=await a(path);assert.equal(check.operations.length,1);assert.equal(check.operations[0].phase,'verified');
  assert.equal((await b('desk')).stats.funnel.started,0);assert.equal(root.cases.size,0);
});

test('judge rooms can only trigger metered provider calls using a server-side example or an active voice step',async t=>{
  const {room,usage,request}=await setup(t);const a=await room(),b=await room();
  const make=async(room,id)=>'cases/'+(await room('demo',{scenario:id})).id;
  const unsafe=await make(a,'gemini');
  await a(unsafe,{command:'simulate',text:scenario('gemini').turn});
  const free=await make(a,'gemini'),r=await a(free);
  await request('chat','',{id:r.id,ticket:r.ticket,text:'Could your rider come after work?'});
  assert.deepEqual(usage(),[0,0]);
  const model=await make(a,'gemini');
  const suggestion=await a(model,{command:'example',revision:1});
  assert.equal(suggestion.copilot.suggestion.slot,'evening');
  await a(model,{command:'example',revision:1},409);
  const other=await make(b,'gemini');
  assert.ok((await b(other,{command:'example'})).modelStatus.cached);
  const voice=await make(a,'voice');
  await a(voice,{command:'speech',step:1},409);
  await a(voice,{command:'voice-demo'});
  await a(voice,{command:'speech',step:1,text:'untrusted'},400);
  const sound=await a(voice,{command:'speech',step:1});assert.equal(sound.state,'ready');
  assert.equal((await a(voice,{command:'speech',step:1})).cached,true);
  await b(voice,{command:'speech',step:1},404);
  await a(voice,{command:'simulate',text:'STOP'});await a(voice,{command:'speech',step:1},409);
  assert.deepEqual(usage(),[1,1]);assert.equal((await a('desk')).stats.usage.speechHits,1);
});

test('the public operator simulation can adjudicate a discrepancy only while owning the case',async t=>{
  const {room,request}=await setup(t);const a=await room();
  const {id}=await a('demo',{scenario:'courier'}),path='cases/'+id;
  const disputed=await a(path,{command:'example'});
  const cmd={command:'decision',decision:'courier',owner:'Support',justification:'Verified attempt evidence with dispatch'};
  await a(path,cmd,403);
  await request(path,'operator',cmd,404);
  await a(path,{command:'take',owner:'Support'});await a(path,{...cmd,owner:'Other'},403);
  const approved=await a(path,cmd);
  assert.equal(approved.payment.exception,'courier');assert.equal(approved.copilot.suspect,false);
  const chat=await request('chat','',{id,ticket:disputed.ticket});
  assert.ok(!JSON.stringify(chat).includes('attempt evidence'));assert.equal(chat.choices.length,0);
  const resumed=await a(path,{command:'resume',owner:'Support'});assert.ok(!resumed.payment.locked);
});

test('an evaluator with a preset brand retains the original contract, no paid AI and no demo settlement',async t=>{
  const {request,row,usage,real}=await setup(t);
  const path='eval/conversations';
  const opened=await request(path,'',{awb:row.awb,tms_api_key:'tenant-transport'});
  assert.deepEqual(Object.keys(opened).sort(),['conversation_id','messages']);
  const id=opened.conversation_id;
  const c=await request('cases/'+id,'operator');assert.equal(c.payment.mode,'allow');
  const msg=text=>request(path+'/'+id+'/messages','',{text});
  await request('chat','',{id,ticket:c.ticket,payment:'start',version:c.payment.version},403);
  await msg(scenario('gemini').turn);await msg('tomorrow morning');
  assert.equal(real.snapshot(row.awb).timeline.length,0);
  const reply=await msg('yes');assert.deepEqual(Object.keys(reply),['messages']);
  assert.deepEqual(Object.keys(reply.messages[0]),['text']);
  await msg('yes');assert.deepEqual(usage(),[0,0]);assert.equal(real.snapshot(row.awb).timeline.length,1);
});
