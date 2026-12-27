import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import {CallSession} from '../public/call-session.js';
import {inputSupport} from '../public/listening.js';
import {supportsEnglish} from '../public/offline-speech.js';

const drain=()=>new Promise(resolve=>setImmediate(resolve));
const result=(transcript,isFinal=true)=>Object.assign([{transcript,confidence:.95}],{isFinal});
function fixture(t,{local=false,auto=true,lang,onDevice=false}={}) {
  const timers=new Map(),recognizers=[],tracks=[],workers=[],nodes=[],requests=[],drafts=[];
  let now=10000,i=0;
  const clock={now:()=>now,set(fn,ms){timers.set(++i,{fn,at:now+ms});return i;},clear:id=>timers.delete(id)};
  const advance=async ms=>{
    const end=now+ms;
    for (;;) {
      const entry=[...timers.entries()].filter(([,x])=>x.at<=end).sort((a,b)=>a[1].at-b[1].at)[0];
      if (!entry) break;
      now=entry[1].at;timers.delete(entry[0]);entry[1].fn();await drain();
    }
    now=end;await drain();
  };
  const env={isSecureContext:true,navigator:{mediaDevices:{async getUserMedia(){
    const track={readyState:'live',enabled:false,stop(){this.readyState='ended';}};
    tracks.push(track);return {getTracks:()=>[track],getAudioTracks:()=>[track]};
  }}},SpeechRecognition:class {
    constructor(){recognizers.push(this);}
    start(track){this.track=track;}
    abort(){this.onend?.();}
    lose(){this.onerror({error:'network'});this.onend?.();}
  }};
  if (local) Object.assign(env,{
    WebAssembly,DecompressionStream,
    AudioContext:class {
      sampleRate=48000;audioWorklet={addModule:async()=>{}};destination={};
      createMediaStreamSource(){return {connect(){},disconnect(){}};}
      createConstantSource(){return {offset:{value:1},connect(){},disconnect(){},start(){},stop(){}};}
      async close(){}
    },
    Worker:class {
      constructor(){workers.push(this);this.messages=[];}
      postMessage(data){this.messages.push(data);}
      terminate(){this.closed=true;}
      emit(data){this.onmessage({data});}
    },
    AudioWorkletNode:class {
      constructor(){nodes.push(this);}
      port={close(){},postMessage(){}};
      connect(){}
      disconnect(){this.off=true;}
    }
  });
  const api=async(path,b)=>{
    if (!b) return {messages:[]};
    requests.push(b);
    if (path==='demo') return {id:'test'};
    if (b.action==='end') return {};
    const english=(b.lang||lang||'en')==='en';
    return {lang:english?'en':'hi',language:english?'en-IN':'hi-IN',keys:[],session:'test',step:requests.length,prompt:''};
  };
  const c=new CallSession({env,time:clock,api,notify:(event,value)=>{if(event==='draft')drafts.push(value);}});
  t.after(()=>c.end());
  const start=async()=>{await c.start({recipe:{},lang,onDevice,auto});await drain();await advance(300);};
  return {c,env,tracks,workers,nodes,recognizers,requests,drafts,start,advance};
}

test('default English uses the local worker for multiple turns, drops stale results and releases resources',async t=>{
  const {c,env,workers,nodes,requests,tracks,recognizers,start,advance}=fixture(t,{local:true});
  assert.ok(supportsEnglish(env,'en-IN'));
  assert.equal(inputSupport({...env,SpeechRecognition:null}),'');
  assert.match(inputSupport({...env,SpeechRecognition:null},'ta-IN'),/unavailable/);
  assert.equal(workers.length,0);
  await start();
  assert.equal(requests[0].lang,'en');assert.equal(requests[1].lang,'en');
  assert.equal(c.phase,'Loading English');assert.equal(tracks[0].enabled,false);
  const w=workers[0];w.emit({type:'ready'});await drain();
  assert.equal(c.phase,'Listening');assert.equal(c.input,'On-device English');
  const {id}=w.messages.at(-1);assert.equal(tracks[0].enabled,true);
  w.emit({id,type:'final',text:'tomorrow evening',confidence:.99});await drain();
  assert.equal(requests.at(-1).text,'tomorrow evening');assert.equal(requests.at(-1).source,'microphone');
  assert.equal(tracks[0].enabled,false);assert.ok(nodes[0].off);
  await advance(300);
  assert.equal(c.phase,'Listening');assert.equal(workers.length,1);assert.equal(nodes.length,2);
  w.emit({id,type:'final',text:'yes',confidence:1});
  assert.equal(requests.length,3);
  w.emit({id:w.messages.at(-1).id,type:'final',text:'yes',review:true});
  assert.equal(c.phase,'Check transcript');assert.equal(requests.length,3);
  c.mute();assert.ok(w.closed);assert.equal(tracks[0].readyState,'ended');assert.equal(recognizers.length,0);
});

test('the optional English check never opens a mic and a new call reuses the warm decoder',async t=>{
  const {c,tracks,workers,nodes,start}=fixture(t,{local:true});
  const check=c.mic.english.check(c.speaker.prime());
  const w=workers[0];w.emit({type:'ready'});await drain();
  const first=nodes[0],id=w.messages[0].id;
  first.port.onmessage({data:new Float32Array(1280)});
  first.port.onmessage({data:null});
  assert.deepEqual(w.messages.map(m=>m.action),['begin','chunk','finish']);
  w.emit({id,type:'final',text:''});
  assert.equal(await check,true);assert.equal(tracks.length,0);assert.ok(first.off);
  await start();assert.equal(c.phase,'Listening');assert.equal(workers.length,1);
  assert.equal(tracks.length,1);assert.notEqual(w.messages.at(-1).id,id);
});

test('push to talk does not send a partial and flushes the English turn on release',async t=>{
  const {c,tracks,requests,workers,nodes,start}=fixture(t,{local:true,auto:false});
  await start();const w=workers[0];w.emit({type:'ready'});await drain();
  assert.equal(c.phase,'Hold to talk');assert.equal(tracks[0].enabled,false);
  c.push();await drain();assert.equal(w.messages.at(-1).hold,true);
  const {id}=w.messages.at(-1);
  w.emit({id,type:'partial',text:'Tomorrow'});
  assert.equal(requests.length,2);c.release();assert.equal(tracks[0].enabled,false);
  nodes[0].port.onmessage({data:null});assert.equal(w.messages.at(-1).action,'finish');
  w.emit({id,type:'final',text:'Tomorrow evening',confidence:1});await drain();
  assert.equal(requests.at(-1).text,'Tomorrow evening');assert.equal(c.phase,'Hold to talk');
});

test('a failed English model never selects online recognition in strict mode',async t=>{
  const {c,workers,tracks,recognizers,start}=fixture(t,{local:true,onDevice:true});
  await start();workers[0].onerror();await drain();
  assert.equal(c.phase,'Text mode');assert.equal(recognizers.length,0);
  assert.match(c.micNotice,/On-device English/);assert.equal(tracks[0].readyState,'ended');
});

test('typing while English loads cancels auto-listen and never submits a delayed result',async t=>{
  const {c,workers,tracks,start,advance,nodes}=fixture(t,{local:true});
  await start();c.edit(true);workers[0].emit({type:'ready'});await advance(1000);
  assert.equal(tracks[0].enabled,false);assert.equal(nodes.length,0);
  c.edit(false);await advance(300);assert.equal(nodes.length,1);
  c.end();assert.equal(tracks[0].readyState,'ended');
});

test('browser reconnects twice on one permission grant and gives an actionable fallback',async t=>{
  const {c,tracks,recognizers,start,advance}=fixture(t,{lang:'hi'});
  await start();recognizers[0].lose();assert.equal(tracks[0].enabled,false);
  await advance(449);assert.equal(recognizers.length,1);
  await advance(1);assert.equal(recognizers.length,2);assert.equal(c.phase,'Listening');
  recognizers[1].lose();await advance(1200);assert.equal(recognizers.length,3);
  recognizers[2].lose();await advance(5000);
  assert.equal(recognizers.length,3);assert.equal(tracks.length,1);
  assert.equal(tracks[0].readyState,'ended');assert.equal(c.phase,'Text mode');assert.match(c.micNotice,/connection/);
});

test('a dropped confirmation becomes a draft and a mute cancels a pending reconnect',async t=>{
  const {c,requests,recognizers,start,advance,drafts}=fixture(t);
  await start();
  recognizers[0].onresult({results:[result('yes'),result('actually',false)]});
  recognizers[0].lose();await advance(5000);
  assert.equal(c.phase,'Check transcript');assert.equal(drafts.at(-1),'yes actually');assert.equal(requests.length,2);
  c.edit(false);await advance(300);recognizers[1].lose();c.mute();await advance(5000);
  assert.equal(recognizers.length,2);assert.equal(requests.length,2);
});

test('a clear opt-out survives a recognition disconnect',async t=>{
  const {requests,recognizers,start}=fixture(t);
  await start();recognizers[0].onresult({results:[result('STOP',false)]});recognizers[0].lose();await drain();
  assert.equal(requests.at(-1).digit,'9');
});

test('worklet handles 44.1 and 48 kHz inputs without echo and flushes a short tail',async()=>{
  for (const rate of [44100,48000]) {
    let Input;
    const chunks=[];
    globalThis.AudioWorkletProcessor=class {port={postMessage(x){chunks.push(x);}};};
    globalThis.registerProcessor=(_,type)=>{Input=type;};
    globalThis.sampleRate=rate;
    try {
      await import('../public/speech/pcm.js?rate='+rate);
      const node=new Input(),samples=new Float32Array(rate).fill(.25);
      const silent=new Float32Array(128);
      for (let i=0;i<rate;i+=128) node.process([[samples.subarray(i,i+128)]],[[silent]]);
      node.port.onmessage();
      assert.equal(chunks.pop(),null);assert.equal(chunks.reduce((sum,x)=>sum+x.length,0),16000);
      assert.ok(chunks.every(x=>x.every(n=>n===.25)));assert.ok(silent.every(n=>!n));
      assert.equal(node.process([]),false);
    } finally {
      delete globalThis.sampleRate;delete globalThis.registerProcessor;delete globalThis.AudioWorkletProcessor;
    }
  }
});

test('bundled WebAssembly and model decode silence locally without any network',async t=>{
  globalThis.self=globalThis;globalThis.location={href:'https://relay.invalid/'};
  t.after(()=>{delete globalThis.self;delete globalThis.location;});
  const {openEnglish}=await import('../public/speech/engine.js');
  const model=await openEnglish(new Response(readFileSync(new URL('../public/speech/en-0.15.bin',import.meta.url))));
  const turn=model.begin(true);
  try {
    assert.equal(turn.feed(new Float32Array(1280)),undefined);
    assert.equal(turn.finish().text,'');
  } finally {turn.close();model.close();}
});
