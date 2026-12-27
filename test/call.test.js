import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {Desk} from '../src/agent.js';
import {sample} from '../src/demo.js';
import {Store} from '../src/store.js';
import {Interpreter} from '../src/interpret.js';
import {createProviders} from '../src/providers.js';
import {api} from '../src/server.js';
import {spokenWords} from '../src/calls.js';
import {scenario} from '../src/scenarios.js';
import {Previews} from '../src/preview.js';

const clock=Date.parse('2026-12-22T10:00:00+05:30');
const status=want=>e=>e.status===want;
const turn=(text,source='microphone',confidence)=>({action:'turn',source,text,confidence});
function setup(t,{model,voice,env={},preview=true}={}) {
  let now=clock,i=201;
  const store=new Store(),seen={ai:[],audio:[]};
  const ai=new Interpreter({provider:'gemini',model:'stub',apiKey:'stub-model',request:async(url,init)=>{
    seen.ai.push(JSON.parse(init.body));
    if (model) return model();
    return Response.json({candidates:[{content:{parts:[{text:'{"topic":"reattempt","slot":"evening"}'}]}}],
      usageMetadata:{totalTokenCount:17}});
  }});
  const desk=new Desk(store,{now:()=>now,ai});
  desk.preview=preview;
  desk.providers=createProviders(store,{PROVIDER_DEMO_ENABLED:'true',ELEVENLABS_API_KEY:'stub-speech',
    ELEVENLABS_VOICE_ID:'VoiceIdForTests',...env},async(url,init)=>{
    const request=JSON.parse(init.body);
    seen.audio.push(request);
    if (voice) return voice();
    return Response.json({audio_base64:Buffer.alloc(155).toString('base64')});
  });
  t.after(()=>store.db.close());
  const calls=desk.voice.calls;
  async function open({brand='Mango Market',lang='en',reason='CUSTOMER_NOT_REACHABLE',providers=true,attempt=2}={}) {
    const c=desk.ingest({...sample(i++,reason,lang,now),brand,attempt_no:attempt});
    c.synthetic=true;
    const request=b=>calls.request(c,b);
    let f=await request({action:'start',lang,providers,revision:c.messages.length});
    const payload=fields=>({session:f.session,step:f.step,...fields});
    const send=async fields=>f=await request(payload(typeof fields==='string'?turn(fields):fields));
    const pay=payment=>send({action:'payment',payment,version:f.payment.version});
    return {c,send,request,payload,pay,voice:()=>request(payload({action:'speech'})),get frame(){return f;},
      snapshot:()=>desk.client('demo').snapshot(c.awb)};
  }
  return {open,desk,store,calls,seen,advance:ms=>now+=ms};
}

test('greetings and requests to repeat preserve an open offer, goodbye ends only the call',async t=>{
  const {open,desk,calls}=setup(t);
  const x=await open();
  const intro=x.frame.prompt;assert.equal((await x.send('Hello')).prompt,intro);
  const first=await x.send('tomorrow evening');
  assert.equal((await x.send('Could you repeat that?')).prompt,first.prompt);
  assert.equal(x.c.proposal.payload.slot,'evening');
  const previousConfirmation=x.payload(turn('yes'));
  const end=await x.send('end this call');
  assert.equal(end.ended,true);assert.equal(end.kind,'hangup');
  assert.equal(x.c.operations.length,0);assert.equal(desk.stopped(x.c),false);
  assert.equal(calls.available(x.c),true);
  await assert.rejects(x.request(previousConfirmation),status(409));
  const resumed=await x.request({action:'start',lang:'en',revision:x.c.messages.length,providers:false});
  assert.equal(resumed.kind,'confirm');assert.notEqual(resumed.session,first.session);
});

test('a turn in another channel invalidates both the old call and its stale confirmation',async t=>{
  const {open,calls,desk}=setup(t),x=await open();
  await x.send('tomorrow evening');
  await desk.receive(x.c.id,'actually Wednesday morning');
  assert.equal(calls.status(x.c).active,false);
  await assert.rejects(x.send('yes'),status(409));
  assert.equal(x.c.operations.length,0);
  assert.equal(calls.available(x.c),true);
});

test('a reminder queued behind a call start rechecks the session under the contact lock',async t=>{
  const {desk,advance}=setup(t);
  const c=desk.ingest({...sample(601,'CUSTOMER_NOT_REACHABLE','en',clock),brand:'Mango Market'});
  c.synthetic=true;advance((desk.reminder+1)*60000);
  const starting=desk.voice.calls.request(c,{action:'start',lang:'en',providers:false,revision:1});
  await Promise.all([starting,desk.tick()]);
  assert.ok(desk.voice.calls.active(c));assert.equal(c.messages.length,1);
  assert.ok(!c.reminded);
});

test('an exhausted preview permits only a validated exit for that room and that live session',async t=>{
  const pool=new Previews({now:()=>clock}),token=await pool.create();
  t.after(()=>pool.clean(true));
  const room=pool.rooms.get(token),desk=room.desk;
  const c=[...desk.cases.values()].find(x=>desk.voice.calls.available(x));
  const f=await desk.voice.calls.request(c,{action:'start',revision:c.messages.length,lang:c.lang,providers:false});
  room.actions=300;
  const path='/api/cases/'+c.id+'/call',fields={session:f.session,step:f.step};
  const match=b=>pool.match('Bearer '+token,null,true,path,{...fields,...b});
  for (const b of [turn('yes'),{action:'speech'},{action:'key',digit:'1'},{action:'end',session:'wrong'},
    {...turn('STOP'),extra:true},{action:'turn',source:'text'}]) await assert.rejects(match(b),status(429));
  assert.equal(await match({action:'end'}),desk);
  assert.equal(await match({action:'key',digit:'9'}),desk);
  assert.equal(await match(turn('STOP')),desk);
  await desk.voice.calls.request(c,{...fields,...turn('STOP')});
  assert.ok(desk.stopped(c));assert.equal(room.actions,300);
  await assert.rejects(match(turn('STOP')),status(429));
});

test('multi-turn Hinglish edits replace both fields and confirm one verified booking',async t=>{
  const {open,seen}=setup(t),x=await open({lang:'hinglish'});
  assert.equal(x.frame.kind,'intro');
  assert.equal((await x.send('Haan, kal kar dena.')).kind,'slots');
  assert.equal((await x.send('Main office jaata hoon, shaam mein kar dena.')).kind,'confirm');
  const old=x.payload(turn('Haan, confirm kar do.'));
  const revised=await x.send('Nahi, actually parso subah kar dena.');
  assert.equal(revised.kind,'confirm');assert.match(revised.prompt,/24.*सुबह/);
  assert.equal(x.c.operations.length,0);
  await assert.rejects(x.request(old),status(409));
  const yes=x.payload(turn('Haan, confirm kar do.'));
  const result=await Promise.allSettled([x.request(yes),x.request(yes)]);
  const passed=result.filter(x=>x.status==='fulfilled');
  assert.equal(passed.length,1);assert.equal(passed[0].value.kind,'verified');
  assert.equal(x.snapshot().timeline.length,1);
  assert.equal(x.snapshot().next_attempt.date,'2026-12-24');
  assert.equal(x.snapshot().next_attempt.slot,'morning');
  assert.equal(seen.ai.length,0);
});

test('recognition in four languages supports alternate wording, correction and explicit approval',async t=>{
  const {open}=setup(t);
  for (const [lang,first,correction,yes] of [
    ['en','Tomorrow afternoon please','Actually, the day after tomorrow in the evening','Yes, I confirm'],
    ['hi','कल सुबह','नहीं, परसों शाम में कर देना।','हाँ कन्फर्म कर दो।'],
    ['ta','நாளை காலை','நாளை மறுநாள் மாலை','ஆம் சரி'],
    ['hinglish','Kal subah','Parso shaam ko','Haan ji, kar do']
  ]) {
    const x=await open({lang});
    assert.equal((await x.send(first)).kind,'confirm',lang);
    assert.equal((await x.send(correction)).kind,'confirm',lang);
    assert.equal(x.c.operations.length,0);
    const frame=await x.send(yes);
    assert.equal(frame.receipt?.phase,'verified',lang);
    assert.equal(frame.receipt.date,'2026-12-24',lang);
    assert.equal(frame.receipt.slot,'evening',lang);
    assert.equal(x.snapshot().timeline.length,1,lang);
  }
});

test('word boundaries, questions and low-confidence fragments never approve a proposal',async t=>{
  const {open}=setup(t);
  const x=await open();
  await x.send('tomorrow morning');
  await assert.rejects(x.send(turn('yes','microphone',0.3)),status(422));
  await x.send('yes, but I am not sure');
  assert.equal(x.c.operations.length,0);assert.equal(x.c.proposal,null);
  await x.send('tomorrow night or tomorrow afternoon');
  await x.send('Confirm?');
  assert.equal(x.c.operations.length,0);
  assert.equal(spokenWords('हाँ कन्फर्म कर दो लेकिन शाम को'),'हाँ कन्फर्म कर दो लेकिन शाम को');
});

test('mixed Hindi dictation keeps both edits and requires a complete, unconditional confirmation',async t=>{
  const {open}=setup(t);
  const x=await open({lang:'hinglish'});
  await x.send('हाँ कल कर देना।');
  await x.send('मैं ऑफिस जाता हूँ शाम में कर देना।');
  assert.equal(x.c.proposal.payload.slot,'evening');
  await x.send('नहीं एक्चुअली परसों सुबह कर देना।');
  assert.equal(x.frame.lang,'hinglish');assert.equal(x.c.operations.length,0);
  const ok=await x.send('हां जी कन्फर्म कर दो');
  assert.equal(ok.receipt.slot,'morning');assert.equal(ok.receipt.date,'2026-12-24');
  assert.equal(x.snapshot().timeline.length,1);
  for (const question of ['हाँ जी कन्फर्म कर दो?', 'हां जी कन्फर्म कर दो लेकिन समय बदलना है','haan ji confirm kar do but wait']) {
    const y=await open({lang:'hinglish'});await y.send('कल सुबह');await y.send(question);
    assert.equal(y.c.operations.length,0);
  }
});

test('ordinary spoken language requests can restate an offer without changing its terms',async t=>{
  const x=await setup(t).open();
  await x.send('Tomorrow evening');
  for (const [text,lang] of [['Could you please speak in Tamil?', 'ta'],['कृपया हिंदी में बात कीजिए।','hi'],['English mein boliye','en']]) {
    const r=await x.send(text);
    assert.equal(r.lang,lang);assert.equal(r.kind,'confirm');
    assert.equal(x.c.proposal.payload.slot,'evening');assert.equal(x.c.operations.length,0);
  }
});

test('a spoken language change can restate a proposal but never decide it',async t=>{
  const x=await setup(t).open();
  await x.send('tomorrow morning');
  const hindi=await x.send('speak in Hindi');
  assert.equal(hindi.lang,'hi');assert.equal(hindi.kind,'confirm');
  assert.match(hindi.prompt,/सुबह/);assert.equal(x.c.operations.length,0);
  const tamil=await x.send({action:'language',lang:'ta'});
  assert.equal(tamil.language,'ta-IN');assert.match(tamil.prompt,/காலை/);
  assert.equal((await x.send({action:'key',digit:'1'})).receipt.phase,'verified');
});

test('direct requests cannot append phone numbers or payment credentials to a simulated call',async t=>{
  const {open,seen}=setup(t),x=await open();
  for(const source of ['microphone','text']) for(const text of ['my OTP is 1865','after work at 98765 12345','UPI PIN is 1478','sample@example.test']) {
    await assert.rejects(x.send(turn(text,source)),status(422));
  }
  assert.equal(x.c.messages.length,1);assert.equal(seen.ai.length,0);assert.equal(seen.audio.length,0);
  assert.equal((await x.send(turn('2026-12-24 morning'))).kind,'confirm');
});

test('payment and a retry preserve the preference without booking or changing transport payment mode',async t=>{
  const {open}=setup(t),x=await open({brand:'Nila Home'});
  assert.equal(x.frame.payment.locked,true);assert.equal(x.frame.kind,'payment');
  await x.send('Tomorrow evening');await x.pay('start');
  assert.equal(x.frame.payment.pending,true);
  await assert.rejects(x.send('yes'),status(409));
  const stale=x.payload({action:'payment',version:x.frame.payment.version,payment:'success'});
  await x.pay('failed');assert.equal(x.frame.payment.locked,true);
  await x.pay('start');await assert.rejects(x.request(stale),status(409));
  const proposal=await x.pay('success');
  assert.equal(proposal.kind,'confirm');assert.match(proposal.prompt,/evening/);
  assert.equal(x.snapshot().timeline.length,0);
  assert.equal((await x.send('yes')).receipt.phase,'verified');
  assert.equal(x.c.pay.history.length,4);assert.equal(x.c.mode,'COD');
  assert.equal(x.snapshot().payment_mode,undefined);assert.equal(x.snapshot().timeline.length,1);
});

test('optional advance can be cancelled and cash chosen, policy changes invalidate the old keypad',async t=>{
  const {open,desk}=setup(t),x=await open({brand:'Kaveri Goods'});
  await x.pay('start');await x.pay('cancelled');
  assert.equal(x.frame.payment.locked,false);
  await x.send('I will pay cash');await x.send('tomorrow afternoon');
  const rule=desk.rules(x.c);
  await desk.setPolicy('demo',x.c.brand,{...rule,advance:{...rule.advance,mode:'mandatory'}});
  await assert.rejects(x.send({action:'key',digit:'1'}),status(409));
  assert.equal(x.c.operations.length,0);
});

test('address correction uses private entry, PIN check and onscreen read-back only',async t=>{
  const {open,seen}=setup(t),x=await open();
  const spoken=await x.send('My address is 56 Example Road near Solar Gate 600020');
  assert.equal(spoken.privateText,true);
  assert.ok(!JSON.stringify(x.c.messages).includes('Solar Gate'));
  await x.voice();await assert.rejects(x.send('yes'),status(409));
  const bad=await x.send(turn('Flat 23, Lake Road, near Solar Gate, PIN 60002','text'));
  assert.match(bad.prompt,/invalid/);await x.voice();
  const check=await x.send(turn('600020','text'));
  assert.match(check.privateReview,/Solar Gate/);assert.doesNotMatch(check.prompt,/Solar Gate/);
  await x.voice();await assert.rejects(x.send('yes'),status(409));
  assert.equal((await x.send({action:'key',digit:'1'})).receipt.action,'address_update');
  await x.voice();
  assert.equal(x.snapshot().address.pincode,'600020');
  assert.equal(seen.ai.length,0);
  assert.doesNotMatch(JSON.stringify(seen.audio),/Solar Gate|56 Example|Lake Road|60002|Mango Market|DLV/);
});

test('the link request, return, handoff, commercial refusal and abuse routes preserve chat policy',async t=>{
  const {open}=setup(t);
  for(const [text,outcome] of [['send me a payment link','prepaid'],['please return the parcel','rto']]) {
    const x=await open();
    assert.equal((await x.send(text)).kind,'confirm');assert.equal(x.c.operations.length,0);
    const done=await x.send('yes');
    assert.equal(done.receipt.action,outcome);assert.equal(done.receipt.phase,'verified');
    if (outcome==='prepaid') {assert.match(done.prompt,/pending/);assert.equal(x.snapshot().payment_mode,'PREPAID_PENDING');}
  }
  for (const [text,kind] of [['let me speak to a person','review'],['give me a refund','policy'],['idiot','closed']]) {
    const x=await open();assert.equal((await x.send(text)).kind,kind);
    assert.equal(x.snapshot().timeline.length,0);
  }
});

test('disputed refusal flags the original report and leaves the payment gate in place',async t=>{
  const x=await setup(t).open({brand:'Nila Home',lang:'hinglish',reason:'CUSTOMER_REFUSED'});
  const frame=await x.send(scenario('mismatch').turn);
  assert.equal(frame.mismatch,true);assert.equal(x.c.reason,'CUSTOMER_REFUSED');
  assert.equal(frame.payment.locked,true);assert.equal(x.c.analysis.cause,'change');
  assert.equal(x.c.operations.length,0);
});

test('a lost write and a failed read never produce a spoken success or a second attempt',async t=>{
  const {open,store,desk,seen}=setup(t);
  const x=await open();
  store.put('pause:'+x.c.awb,true);store.put('drop:'+x.c.awb,true);
  await x.send('tomorrow morning');const last=await x.send('yes');
  assert.equal(last.kind,'review');assert.equal(last.ended,true);assert.equal(last.receipt.phase,'unverified');
  assert.doesNotMatch(last.prompt,/confirmed|booked|scheduled/i);
  await x.voice();assert.doesNotMatch(seen.audio[0].text,/confirmed|booked|scheduled/i);
  const key=x.c.operations[0].key;
  await desk.reconcile(x.c.id);assert.equal(x.c.operations[0].phase,'verified');
  assert.equal(x.c.operations[0].key,key);assert.equal(x.snapshot().timeline.length,1);
  await assert.rejects(x.voice(),status(409));
});

test('STOP can supersede stale input, takeover, pending payment, or a delayed speech response',async t=>{
  let release,started;
  const start=new Promise(resolve=>started=resolve);
  const {open,desk}=setup(t,{voice:()=>new Promise(resolve=>{started();release=()=>resolve(Response.json({audio_base64:Buffer.alloc(155).toString('base64')}));})});
  const x=await open({brand:'Nila Home'});
  const stale=x.payload(turn('STOP'));
  const task=x.voice();await start;
  await x.pay('start');await desk.ops(x.c.id,'take','Reviewer');
  await assert.rejects(x.send('yes'),status(409));
  const blocked=await x.request(stale);
  assert.equal(blocked.state,'stopped');assert.equal(blocked.prompt,'');
  assert.equal(x.c.pay.state,'cancelled');assert.equal(desk.stopped(x.c),true);
  release();await assert.rejects(task,status(409));
  assert.equal(x.snapshot().timeline.length,1);assert.equal(x.snapshot().timeline[0].event,'opt_out');
  for (const word of ['स्टॉप','ஸ்டாப்','Stop!']) assert.equal(spokenWords(word),'STOP');
});

test('only synthetic calls may spend credits and only on bounded prompts under the same room limits',async t=>{
  const {open,seen}=setup(t,{env:{GEMINI_ROOM_CALLS:'1',SPEECH_ROOM_CHARACTERS:'150'}});
  const x=await open();
  assert.equal((await x.voice()).state,'ready');
  assert.equal((await x.voice()).state,'browser');
  const y=await open();assert.equal((await y.voice()).cached,true);
  assert.equal(seen.audio.length,1);
  await x.send('tomorrow');
  await x.send('Please come after work, Veridiana');
  assert.equal(seen.ai.length,1);
  assert.doesNotMatch(JSON.stringify(seen.ai),/Veridiana|Mango Market|DLV|2026-/);
  assert.equal(x.frame.kind,'confirm');assert.equal(x.c.operations.length,0);
  assert.equal((await x.voice()).state,'limited');
  await y.send('try after lunch');assert.equal(seen.ai.length,1);
  const z=await open({providers:false});
  await z.send('come after lunch');assert.equal(seen.ai.length,1);
  await assert.rejects(z.voice(),status(409));
  assert.equal((await x.send('yes')).receipt.phase,'verified');assert.equal(x.c.operations[0].assisted,'gemini');
});

test('provider failure and restricted public rooms preserve clarification and local workflow',async t=>{
  for (const enabled of ['true','false']) {
    const failure=async()=>{throw Error('provider offline');};
    const {open,seen}=setup(t,{model:failure,voice:failure,env:{PROVIDER_DEMO_ENABLED:enabled}});
    const x=await open();
    if (enabled==='true') assert.equal((await x.voice()).state,'unavailable');
    else assert.equal(x.frame.canSpeak,false);
    await x.send('tomorrow');await x.send('come after work');
    assert.equal(x.frame.kind,'slots');assert.equal(x.c.operations.length,0);
    assert.equal(seen.ai.length,enabled==='true'?1:0);
    await x.send('morning');assert.equal((await x.send('yes')).receipt.phase,'verified');
  }
});

test('session boundaries reject forged commands, operator changes, uncertain input and expired turns',async t=>{
  const {open,advance,calls,desk}=setup(t),x=await open();
  await assert.rejects(x.request(x.payload({action:'speech',prompt:'user text'})),status(400));
  await assert.rejects(x.request(x.payload({action:'key',digit:'8'})),status(400));
  await assert.rejects(x.request({...x.payload(turn('yes')),session:'other'}),status(409));
  await assert.rejects(x.request(x.payload({...turn('tomorrow'),audio:'microphone'})),status(400));
  await desk.ops(x.c.id,'take','Reviewer');
  assert.equal(calls.status(x.c).active,false);
  await assert.rejects(x.send('tomorrow'),status(409));
  const y=await open();advance(11*60000);await desk.tick();
  await assert.rejects(y.send('yes'),status(409));
  assert.equal(y.c.operations.length,0);
  const z=await open();z.c.evalOpened=true;
  await assert.rejects(z.send('yes'),status(403));
  z.c.evalOpened=false;z.c.synthetic=false;await assert.rejects(z.send('yes'),status(403));
});

test('HTTP calls require an isolated room, reject raw speech payloads and preserve normal chat access',async t=>{
  const {desk,seen}=setup(t,{preview:false});
  const svc=api(desk,{token:'operator',previews:true,evalOn:true});
  svc.listen(0,'127.0.0.1');await once(svc,'listening');t.after(()=>svc.close());
  const base='http://127.0.0.1:'+svc.address().port+'/api/';
  const post=async(path,token,data,status=200)=>{
    const r=await fetch(base+path,{method:data?'POST':'GET',body:JSON.stringify(data),
      headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'}});
    assert.equal(r.status,status,path);
    const body=await r.text();assert.doesNotMatch(body,/stub-speech|VoiceIdForTests|stub-model/);
    return JSON.parse(body);
  };
  const a=(await post('preview','',{})).token,b=(await post('preview','',{})).token;
  const {id}=await post('demo',a,{lang:'en',reason:'CUSTOMER_NOT_REACHABLE',brand:'Mango Market'});
  const path='cases/'+id+'/call';
  const data={action:'start',revision:1,providers:true,lang:'en'};
  await post(path,'',data,401);await post(path,b,data,404);
  const start=await post(path,a,data);
  const session={session:start.session,step:start.step};
  await post(path,a,{...session,action:'speech',text:'untrusted'},400);
  await post(path,a,{...session,...turn('after work'),destination:'untrusted'},400);
  await post(path,a,{...session,action:'speech'});
  assert.equal(seen.audio.length,1);
  await post(path,a,{...session,...turn('tomorrow afternoon')});
  const current=await post(path,a);
  assert.equal(current.active,true);assert.equal(current.step,2);
  await post(path,a,{...session,...turn('yes')},409);
  const result=await post(path,a,{...session,step:2,action:'key',digit:'1'});
  assert.equal(result.receipt.phase,'verified');
  const detail=await post('cases/'+id,a);assert.equal(detail.operations.length,1);
  assert.equal(detail.messages.at(-1).sender,'agent');
  const chat=await post('chat','',{ticket:detail.ticket,id});assert.equal(chat.state,'resolved');
  assert.equal((await post(path,a)).active,false);
});
