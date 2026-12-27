import test from 'node:test';
import assert from 'node:assert/strict';
import {Desk} from '../src/agent.js';
import {Store} from '../src/store.js';
import {sample} from '../src/demo.js';
import {Interpreter,safeWords} from '../src/interpret.js';
import {Allowance,PromptCache,createProviders} from '../src/providers.js';
import {scenario,exampleTurn} from '../src/scenarios.js';
import {copilot} from '../src/copilot.js';
import {detail,report} from '../src/operations.js';

const now=Date.parse('2026-12-22T04:30:00Z');
const answer={topic:'reattempt',slot:'evening',day:'unknown',secondary:'none',cause:'unknown',uncertain:false};
const response=object=>Response.json({candidates:[{content:{parts:[{text:JSON.stringify(object)}]}}],
  usageMetadata:{promptTokenCount:155,totalTokenCount:205}});
function fixture(t,handler=()=>response(answer),env={}) {
  const store=new Store();t.after(()=>store.db.close());
  const requests=[];
  const ai=new Interpreter({provider:'gemini',apiKey:'fixture-secret',model:'fixture',request:async(url,options)=>{
    const packet=JSON.parse(options.body);
    requests.push(packet);
    return handler(packet);
  }});
  const desk=new Desk(store,{now:()=>now,ai});
  desk.providers=createProviders(store,{PROVIDER_DEMO_ENABLED:'true',...env},()=>{throw Error('Unexpected speech request');});
  let index=0;
  const make=(reason='CUSTOMER_NOT_REACHABLE',lang='en')=>desk.ingest(sample(++index,reason,lang,now));
  return {desk,store,ai,requests,make};
}

test('four languages distinguish disputed refusal, lack of change and online payment from a return',async t=>{
  const {desk,make,requests}=fixture(t);
  const variants=[
    ['en','I did not refuse delivery. The driver had no change. Please try tomorrow evening. I can pay online.'],
    ['hinglish',scenario('mismatch').turn],
    ['hi','मैंने ऑर्डर रद्द नहीं किया, डिलीवरी वाले के पास छुट्टे नहीं थे। कल शाम आना, ऑनलाइन भुगतान करूँगा।'],
    ['ta','நான் ரத்து செய்யவில்லை. டெலிவரி செய்ய வந்தவரிடம் சில்லறை இல்லை. நாளை மாலை வரவும், ஆன்லைனில் செலுத்தலாம்.']
  ];
  for (const [lang,text] of variants) {
    const c=make('CUSTOMER_REFUSED',lang);await desk.receive(c.id,text);
    const a=detail(c,now,desk).copilot;
    assert.equal(a.suspect,true,lang);assert.equal(a.risk,'Review');
    assert.match(a.summary,/wants delivery.*change.*online.*2026-12-23 evening/);
    assert.equal(c.lang,lang);assert.ok(!c.proposal);assert.equal(c.operations.length,0);
    assert.equal(c.reason,'CUSTOMER_REFUSED');assert.ok(!c.finding);
    assert.ok(!JSON.stringify(a).includes(text));
    await desk.receive(c.id,'slot');assert.equal(c.proposal.action,'reattempt');assert.equal(c.proposal.payload.slot,'evening');
  }
  assert.equal(requests.length,0);
});
test('conflicts, negations and corrections invalidate stale slots and require fresh consent',async t=>{
  const {desk,make}=fixture(t);
  for (const message of ['I can pay online or cash','Return the parcel or deliver tomorrow','I did not refuse, but do not come tomorrow evening']) {
    const c=make('CUSTOMER_REFUSED');
    await desk.receive(c.id,'tomorrow morning');await desk.receive(c.id,message);
    assert.ok(!c.proposal,message);await desk.receive(c.id,'yes');assert.equal(c.operations.length,0,message);
  }
  const c=make();await desk.receive(c.id,'tomorrow evening');
  await desk.receive(c.id,'Actually change my evening to morning tomorrow');
  assert.equal(c.proposal.payload.slot,'morning');assert.equal(c.operations.length,0);
  assert.equal(c.analysis.slot,'morning');
});

test('Gemini receives category context only and the selected suggestion is attributed after verification',async t=>{
  const {desk,make,requests}=fixture(t);
  const c=make();
  await desk.receive(c.id,'tomorrow morning');
  await desk.receive(c.id,'Could you bring it after work, Varun?');
  assert.equal(requests.length,1);
  const input=JSON.parse(requests[0].contents[0].parts[0].text);
  assert.equal(input.pending,'reattempt');assert.equal(input.priorSlot,'morning');assert.equal(input.hasDay,true);
  const outbound=JSON.stringify(requests);
  for (const value of ['Varun',c.ticket,c.awb,c.contact,c.city,c.brand,'2026-12-23','fixture-secret'])
    assert.ok(!outbound.toLowerCase().includes(value.toLowerCase()),'a private value left the process');
  assert.equal(c.proposal.payload.slot,'evening');assert.equal(c.operations.length,0);
  assert.equal(report([c],now,desk).usage.assisted,0);
  await desk.receive(c.id,'yes');
  const stats=report([c],now,desk);assert.equal(stats.usage.assisted,1);
  assert.equal(stats.usage.tokens,205);assert.equal(stats.usage.input,155);assert.equal(stats.modelCalls,1);
  assert.equal(c.operations[0].assisted,'gemini');
  const d=make();
  await desk.receive(d.id,scenario('gemini').turn);await desk.receive(d.id,'tomorrow morning');
  await desk.receive(d.id,'yes');assert.equal(report([d],now,desk).usage.assisted,0);
});
test('a valid time with an invented visit or payment claim cannot create a discrepancy or a payment request',async t=>{
  const {desk,make}=fixture(t,()=>response({...answer,cause:'no_visit',secondary:'prepaid'}));
  const c=make();await desk.receive(c.id,scenario('gemini').turn);
  const memo=detail(c,now,desk);
  assert.equal(c.draft.slot,'evening');
  assert.equal(memo.copilot.suspect,false);assert.equal(memo.copilot.suggestion.cause,'unknown');
  assert.equal(memo.copilot.suggestion.secondary,'none');assert.equal(c.analysis.payment,undefined);
  assert.ok(c.modelStatus.filtered);assert.equal(c.operations.length,0);
  await desk.receive(c.id,'tomorrow');assert.equal(c.proposal.action,'reattempt');
});
test('uncertain, untrusted and failed replies fall back locally without granting consent',async t=>{
  for (const handler of [
    ()=>response({...answer,uncertain:true}),()=>response({...answer,confirmation:'yes'}),
    ()=>response({...answer,day:'other'}),()=>response({...answer,slot:'midnight'}),
    ()=>response({...answer,topic:'rto',slot:'unspecified'}),
    ()=>new Response('provider secret',{status:500}),()=>{throw Error('provider secret');}
  ]) {
    const {desk,make}=fixture(t,handler);const c=make();
    await desk.receive(c.id,scenario('gemini').turn);assert.ok(!c.proposal&&!c.draft.slot);
    await desk.receive(c.id,'yes');assert.equal(c.operations.length,0);
    assert.ok(!JSON.stringify(c).includes('provider secret'));
    await desk.receive(c.id,'tomorrow afternoon');await desk.receive(c.id,'yes');
    assert.equal(c.outcome,'reattempt');
  }
});
test('previews send only the fixed example on demand, while evaluation ignores all model prompts',async t=>{
  const {desk,make,requests}=fixture(t);desk.preview=true;
  const ask=scenario('gemini').turn;
  for (const [source,requested,line] of [['gemini',false,ask],['gemini',true,'please come after work'],['recovery',true,ask],['gemini',true,ask]]) {
    const row=make();row.scenario=source;row.evalOpened=requested&&line===ask&&source==='gemini';
    await desk.receive(row.id,line,undefined,requested);assert.equal(requests.length,0);
  }
  const c=make();c.scenario='gemini';
  await desk.receive(c.id,ask,undefined,true);assert.equal(requests.length,1);assert.equal(c.draft.slot,'evening');
  const d=make();d.scenario='gemini';await desk.receive(d.id,ask,undefined,true);
  assert.equal(requests.length,1);assert.equal(d.modelHits,1);assert.ok(!d.modelCalls);
  for (const s of ['please call on १२३४५','send it to foo@bar.in','பெயர் உதவி','my name is example','flat 3','tomorrow ६ pm']) assert.equal(safeWords(s),'');
});
test('each curated language uses its own fixed example and passes only closed delivery vocabulary',async t=>{
  const {desk,make,requests}=fixture(t,undefined,{GEMINI_ROOM_CALLS:'4'});desk.preview=true;
  for (const lang of ['en','hi','hinglish','ta']) {
    const c=make('CUSTOMER_NOT_REACHABLE',lang);c.scenario='gemini';
    const turn=exampleTurn(c);assert.ok(safeWords(turn),lang);
    await desk.receive(c.id,turn,1,true);
    assert.equal(c.modelStatus?.state,'suggested',lang);
    const input=JSON.parse(requests.at(-1).contents[0].parts[0].text);
    assert.equal(input.language,lang);assert.equal(input.words,safeWords(turn));
    assert.equal(c.operations.length,0);
  }
  assert.equal(requests.length,4);
});
test('batch interpretation has an input allowlist, bounded size and exact output shape',async t=>{
  const {ai,requests}=fixture(t,()=>response([answer,answer]));
  const row={lang:'en',text:'once I get off work',context:{reported:'external name',priorSlot:'private message'}};
  const result=await ai.batch([row,row]);assert.equal(result.suggestions.length,2);
  assert.equal(requests[0].generationConfig.responseJsonSchema.minItems,2);
  assert.ok(!JSON.stringify(requests).includes('external name'));
  await assert.rejects(()=>ai.batch([row,{lang:'en',text:'phone 1234567890'}]));
  await assert.rejects(()=>ai.batch(Array(17).fill(row)));
  assert.equal((await ai.batch([row,row,row])).state,'invalid');
  assert.equal(requests.length,2);
});

test('per-room and shared IST caps, daily reset and persistent cache prevent surprise calls',async t=>{
  const {store}=fixture(t);
  let time=now;
  const rules={GEMINI_DAILY_CALLS:'2',GEMINI_ROOM_CALLS:'1',SPEECH_DAILY_CHARACTERS:'12',SPEECH_ROOM_CHARACTERS:'8'};
  const gate=new Allowance(store,rules,()=>time);
  const a={},b={};
  assert.ok(await gate.reserve('gemini',1,a));assert.ok(!await gate.reserve('gemini',1,a));
  assert.ok(await gate.reserve('gemini',1,b));
  assert.ok(!await new Allowance(store,rules,()=>time).reserve('gemini',1,{}));
  assert.ok(!await gate.reserve('speech',9,a));assert.ok(await gate.reserve('speech',7,a));assert.ok(!await gate.reserve('speech',6,b));
  time=Date.parse('2026-12-22T18:30:00Z');assert.ok(await gate.reserve('gemini',1,a));
  assert.ok(!await new Allowance(store,{GEMINI_DAILY_CALLS:'bad'},()=>time).reserve('gemini',1));
  const cache=new PromptCache(store,()=>time);
  let calls=0;
  const job=async()=>{calls++;return {state:'suggested',...answer};};
  const run=()=>cache.run('model',['en','fixed'],job);
  const outputs=await Promise.all([run(),run(),run()]);
  assert.equal(calls,1);assert.equal(outputs.filter(x=>x.cached).length,2);
  assert.ok((await new PromptCache(store,()=>time).run('model',['en','fixed'],job)).cached);
  time+=86400001;await run();assert.equal(calls,2);
});
test('a courier discrepancy remains visible after resolution without another automatic write',async t=>{
  const {desk,make}=fixture(t);
  const c=make('CUSTOMER_REFUSED');
  await desk.receive(c.id,'The rider never came, I still want my parcel. Please come tomorrow morning.');
  await desk.receive(c.id,'yes');assert.equal(c.state,'resolved');
  const advice=copilot(c,desk.payment(c),now);
  assert.equal(advice.suspect,true);assert.equal(advice.review,true);
  assert.equal(c.operations.length,1);
  await desk.receive(c.id,'You booked the wrong time');
  assert.equal(c.disputed,true);assert.equal(c.operations.length,1);
  assert.equal(report([c],now,desk).freight.eligible,0);
});
