import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Interpreter,safeWords,configuredInterpreter} from '../src/interpret.js';
import {Store} from '../src/store.js';
import {Desk} from '../src/agent.js';
import {sample} from '../src/demo.js';

function modelDesk(t,answer) {
  const now=Date.parse('2026-12-22T09:00:00+05:30');
  const calls=[];
  const ai=new Interpreter({provider:'gemini',model:'fixture',apiKey:'test-only',request:async(url,options)=>{
    calls.push({url,body:JSON.parse(options.body)});
    const text=JSON.stringify(answer);
    return Response.json({candidates:[{content:{parts:[{text}]}}]});
  }});
  const store=new Store();
  t.after(()=>store.db.close());
  const desk=new Desk(store,{now:()=>now,ai});
  const c=desk.ingest(sample(0,'CUSTOMER_NOT_REACHABLE','en',now));
  return {c,calls,send:text=>desk.receive(c.id,text)};
}

test('the model sees no raw digits, addresses, named entities, credentials, or conversation history',async t=>{
  for (const s of ['Flat 40, Sunflower Road','ask me on a@b.in','आप मुझे ९८७६५४३२१० पर फोन करें','phone +91 123-456-7890','நாளை வீட்டு எண் ௫௫']) assert.equal(safeWords(s),'');
  const {calls,c,send}=modelDesk(t,{topic:'reattempt',slot:'evening'});
  await send('Could your courier bring it by after work, Arjun?');
  assert.equal(calls.length,1);
  const req=JSON.stringify(calls[0]);
  for (const s of ['Arjun','test-only',c.awb,c.ticket,c.brand,c.city]) assert.ok(!req.toLowerCase().includes(s.toLowerCase()));
  assert.equal(c.draft.slot,'evening');
  assert.equal(c.operations.length,0);
  await send('tomorrow');
  assert.equal(c.proposal.payload.slot,'evening');
  assert.equal(c.operations.length,0);
  await send('yes');
  assert.equal(c.outcome,'reattempt');assert.equal(calls.length,1);
});

test('policy, STOP and deterministic input always bypass a model suggestion',async t=>{
  const {calls,c,send}=modelDesk(t,{topic:'rto',slot:'unspecified'});
  await send('tomorrow afternoon');await send('give me a discount');await send('stop');
  assert.equal(calls.length,0);
  assert.deepEqual(c.operations.map(o=>o.action),['opt_out']);
});

test('malformed or overprivileged output is discarded without exposing provider text',async t=>{
  const {calls,c,send}=modelDesk(t,{topic:'prepaid',slot:'unspecified',confirmed:true,reply:'secret text'});
  await send('Can your rider come by once I get off work');
  assert.equal(calls.length,1);assert.ok(!c.proposal);
  assert.equal(c.operations.length,0);assert.ok(!JSON.stringify(c).includes('secret text'));
});
test('local Ollama contract, transient provider failure and cost cap',async()=>{
  let times=0;
  const ai=new Interpreter({provider:'ollama',model:'test:1',budget:2,request:async(url,{body})=>{
    assert.equal(url,'http://127.0.0.1:11434/api/chat');
    assert.equal(JSON.parse(body).stream,false);
    if (++times===2) throw new Error('unavailable');
    return Response.json({message:{content:'{"topic":"handoff","slot":"unspecified"}'}});
  }});
  const text='Can I speak with someone';
  assert.equal((await ai.classify(text,'en')).topic,'handoff');
  assert.equal((await ai.classify(text,'en')).state,'unavailable');
  assert.equal((await ai.classify(text,'en')).state,'limited');
  assert.throws(()=>configuredInterpreter({AI_PROVIDER:'gemini',AI_MODEL:'test'}));
});
