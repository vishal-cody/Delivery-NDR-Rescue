import test from 'node:test';
import assert from 'node:assert/strict';
import {inputSupport,inputError,localSpeech,Microphone,Silence,Interruption} from '../public/listening.js';
import {CallSession} from '../public/call-session.js';
import {CallSpeaker} from '../public/output.js';
import {selectVoice} from '../public/playback.js';
import {Desk} from '../src/agent.js';
import {Store} from '../src/store.js';
import {sample} from '../src/demo.js';
import {detail} from '../src/operations.js';

const drain=async()=>{await new Promise(resolve=>setImmediate(resolve));};
const result=(transcript,confidence=.94,isFinal=true)=>Object.assign([{transcript,confidence}],{isFinal});
function fakeTime() {
  const pending=new Map();
  let n=0,now=100000;
  return {now:()=>now,set(fn,ms){pending.set(++n,{fn,at:now+ms});return n;},clear:i=>pending.delete(i),
    advance(ms){const until=now+ms;
      for (;;) {
        const next=[...pending.entries()].filter(([,job])=>job.at<=until).sort((a,b)=>a[1].at-b[1].at)[0];
        if (!next) break;
        pending.delete(next[0]);now=next[1].at;next[1].fn();
      }
      now=until;
    }};
}
function browser({pack='unavailable',permission='granted',synthesis=true,continuous=true}={}) {
  const tracks=[],recognizers=[],voices=[],requests=[];
  let grant;
  class Recognition {
    static async available(o) {assert.equal(o.processLocally,true);return pack;}
    constructor(){recognizers.push(this);}
    get processLocally(){return !!this.local;}
    set processLocally(value){this.local=value;}
    start(track) {
      if(!continuous&&track) throw TypeError('Legacy browser');
      this.track=track;this.started=true;
    }
    stop(){this.stopped=true;this.onend?.();}
    abort(){this.aborted=true;this.onend?.();}
    hear(...results){this.onresult?.({results});}
  }
  const getUserMedia=async options=>{
    requests.push(options);
    if (permission==='denied') throw Object.assign(Error(),{name:'NotAllowedError'});
    const track={readyState:'live',enabled:true,stop(){this.readyState='ended';this.enabled=false;}};
    tracks.push(track);
    if (permission==='waiting') await new Promise(resolve=>grant=resolve);
    return {getTracks:()=>[track],getAudioTracks:()=>[track]};
  };
  const env={SpeechRecognition:Recognition,isSecureContext:true,navigator:{mediaDevices:{getUserMedia}}};
  if (synthesis) {
    env.SpeechSynthesisUtterance=class {constructor(text){this.text=text;}};
    env.speechSynthesis={
      getVoices:()=>[{lang:'hi-IN',localService:true}],
      speak(u){voices.push(u);u.onstart?.();},cancel(){if(voices.length)voices.at(-1).cancelled=true;}
    };
  }
  return {env,voices,requests,tracks,recognizers,grant:()=>grant(),get last(){return recognizers.at(-1);}};
}
function recorder(b) {
  const clock=fakeTime(),events=[];
  const handlers=Object.fromEntries(['partial','final','error','idle','uncertain','activity'].map(k=>[k,(...v)=>events.push([k,...v])]));
  const mic=new Microphone(handlers,b.env,clock);
  return {clock,events,mic};
}

test('no permission on load, secure-context and unsupported recognition diagnostics, prefixed fallback',async()=>{
  const b=browser(),{mic}=recorder(b);
  assert.equal(b.requests.length,0);
  assert.match(inputSupport({...b.env,isSecureContext:false}),/HTTPS/);
  assert.match(inputSupport({...b.env,SpeechRecognition:null}),/unavailable/);
  assert.match(inputSupport({...b.env,navigator:{}}),/cannot open/);
  b.env.webkitSpeechRecognition=b.env.SpeechRecognition;delete b.env.SpeechRecognition;
  assert.equal(inputSupport(b.env),'');
  assert.equal(await mic.open(),true);assert.equal(b.requests.length,1);
  assert.equal(b.requests[0].audio.echoCancellation,true);
  assert.equal(b.requests[0].video,false);
  assert.equal(b.tracks[0].enabled,false);
  mic.listen({locale:'ta-IN'});assert.equal(b.last.lang,'ta-IN');
  assert.equal(b.tracks[0].enabled,true);mic.close();
  assert.equal(b.tracks[0].readyState,'ended');assert.equal(b.last.aborted,true);
});

test('denial, audio hardware loss, network error and a grant after hang-up leave no active track',async()=>{
  const denied=browser({permission:'denied'});const d=recorder(denied);
  assert.equal(await d.mic.open(),false);
  assert.match(d.events.at(-1)[1],/denied/);assert.equal(d.mic.ready,false);
  const slow=browser({permission:'waiting'}),s=recorder(slow);
  const pending=s.mic.open();s.mic.close();slow.grant();assert.equal(await pending,false);
  assert.equal(slow.tracks[0].readyState,'ended');
  const lost=browser(),l=recorder(lost);
  await l.mic.open();lost.tracks[0].onended();
  assert.match(l.events.at(-1)[1],/Microphone unavailable/);
  await l.mic.open();l.mic.listen({locale:'hi-IN'});lost.last.onerror({error:'network'});
  assert.equal(lost.tracks[1].readyState,'ended');assert.match(l.events.at(-1)[1],/connection/);
  assert.match(inputError('service-not-allowed'),/denied/);
});

test('uses installed recognition on device and fails closed if the browser cannot enforce it',async()=>{
  const b=browser({pack:'available'});
  const {mic}=recorder(b);
  assert.equal(await localSpeech(b.env,'hi-IN'),true);
  assert.equal(await localSpeech(browser().env,'hi-IN'),false);
  await mic.open();mic.listen({locale:'hi-IN',local:true});
  assert.equal(b.last.processLocally,true);mic.close();
  delete b.env.SpeechRecognition.prototype.processLocally;
  assert.equal(await localSpeech(b.env,'hi-IN'),false);
  await mic.open();assert.equal(mic.listen({locale:'hi-IN',local:true}),false);
  assert.equal(b.tracks.at(-1).readyState,'ended');
});

test('deduplicates interim fragments and waits for a spoken correction before submitting',async()=>{
  const b=browser(),{mic,events,clock}=recorder(b);
  await mic.open();mic.listen({locale:'en-IN'});
  const a=b.last;
  a.hear(result('yes',.96,false));clock.advance(300);
  a.hear(result('yes'));clock.advance(620);a.onspeechstart();
  a.hear(result('yes'),result('actually',.67,false));clock.advance(600);
  assert.equal(events.some(([k])=>k==='final'),false);
  a.hear(result('yes'),result('actually Tuesday afternoon'));
  a.hear(result('yes'),result('actually Tuesday afternoon'));
  clock.advance(1200);
  assert.deepEqual(events.filter(([k])=>k==='final'),[['final','yes actually Tuesday afternoon',.94]]);
  assert.equal(a.aborted,true);assert.equal(b.tracks[0].enabled,false);
  a.hear(result('confirm'));clock.advance(1800);
  assert.equal(events.filter(([k])=>k==='final').length,1);
  mic.close();
});

test('push to talk waits for release, refuses incomplete or uncertain words and supports legacy start()',async()=>{
  const b=browser({continuous:false}),{mic,events,clock}=recorder(b);
  await mic.open();mic.listen({locale:'hi-IN',hold:true});
  assert.ok(b.last.started);assert.equal(b.last.track,undefined);
  b.last.hear(result('कल शाम'));clock.advance(2800);assert.equal(events.at(-1)[0],'partial');
  mic.release();clock.advance(350);assert.equal(events.at(-1)[0],'final');
  mic.listen({locale:'en-IN'});b.last.hear(result('yes',.22));clock.advance(1200);
  assert.equal(events.at(-1)[0],'uncertain');
  mic.listen({locale:'en-IN'});b.last.hear(result('yes'),result('but',.8,false));b.last.onend();
  clock.advance(1200);assert.deepEqual(events.at(-1),['idle','yes but']);
  mic.close();
});

test('silence prompts once across restarts and interruption requires sustained sound',()=>{
  const sil=new Silence();sil.begin(0);sil.begin(8000);
  assert.equal(sil.check(13800),undefined);
  assert.equal(sil.check(14000),'still');sil.begin(18000);
  assert.equal(sil.check(34000),'goodbye');sil.reset();sil.begin(35000);sil.activity(42000);
  assert.equal(sil.check(48000),undefined);assert.equal(sil.check(56000),'still');
  const barge=new Interruption();
  assert.equal(barge.hearsSpeech(.14,0),false);assert.equal(barge.hearsSpeech(.01,100),false);
  assert.equal(barge.hearsSpeech(.16,160),false);assert.equal(barge.hearsSpeech(.19,360),true);
});

test('cancelled speech never restarts, model outage uses browser voice and stale server prompts fail silent',async()=>{
  const b=browser();const events=[];
  const speaker=new CallSpeaker({started:x=>events.push(x)},b.env);
  const f={prompt:'Please choose a day',language:'hi-IN',canSpeak:true};
  const p=speaker.speak(f,async()=>({state:'limited'}));await drain();
  assert.match(events[0],/limit/);assert.equal(b.voices[0].voice.localService,true);
  speaker.stop();assert.equal(await p,'interrupted');assert.ok(b.voices[0].cancelled);
  assert.equal(await speaker.speak(f,async()=>{throw {status:409};}),'expired');
  let resolve;
  const job=speaker.speak(f,()=>new Promise(done=>resolve=done));
  speaker.stop();resolve({state:'unavailable'});await drain();
  assert.equal(await job,'interrupted');assert.equal(b.voices.length,1);
  const unavailable=new CallSpeaker({started:()=>{}},browser({synthesis:false}).env);
  assert.equal(await unavailable.speak(f),'unavailable');
  const voices=[{lang:'ta-IN'},{lang:'hi-IN'},{lang:'hi_IN',localService:true}];
  assert.equal(selectVoice(voices,'hi-IN'),voices[2]);
  speaker.close();
});

test('a metered ElevenLabs clip is replayed from memory with timing, gain and clean disconnect',async()=>{
  const b=browser(),events=[],sources=[];
  const speaker=new CallSpeaker({started:x=>events.push(x),word:i=>events.push(i)},b.env);
  const ctx=speaker.context={currentTime:10,state:'running',destination:{},close:async()=>{},
    createBufferSource:()=>{const node={connect(){},disconnect(){this.disconnected=true;},start(){},stop(){}};
      sources.push(node);return node;},
    decodeAudioData:async()=>({}),createGain:()=>({gain:{},connect(){},disconnect(){}}),
    createAnalyser:()=>({disconnect(){},getByteTimeDomainData(v){v.fill(151);}})};
  const f={prompt:'Safe response',language:'en-IN',canSpeak:true};
  let requests=0;
  const request=async()=>{requests++;return {state:'ready',audio:Buffer.alloc(150).toString('base64'),times:[0,.2,.4]};};
  const play=speaker.speak(f,request);await drain();ctx.currentTime=10.25;
  assert.ok(speaker.level()>0);assert.equal(events.at(-1),1);
  speaker.setVolume(.3);assert.equal(speaker.job.gain.gain.value,.3);
  sources[0].onended();assert.equal(await play,'done');assert.ok(sources[0].disconnected);
  const replay=speaker.speak(f,request);await drain();speaker.close();
  assert.equal(await replay,'interrupted');assert.equal(requests,1);
});

// Run the actual browser coordinator through the desk and TMS simulator.
// Only microphone events, playback, time and HTTP transport are test doubles.
function integration(t,options={}) {
  const b=browser(options),time=fakeTime(),events=[],requests=[];
  const desk=new Desk(new Store(),{now:()=>Date.parse('2026-12-22T04:30Z')+time.now()});
  const c=desk.ingest({...sample(91,options.reason||'CUSTOMER_NOT_REACHABLE','en',desk.now()),
    brand:options.brand||'Mango Market',attempt_no:2});
  c.synthetic=true;
  const send=async(path,data,retried,signal)=>{
    requests.push({path,data});
    if (path==='demo') return {id:c.id};
    if (path==='cases/'+c.id) return detail(c,desk.now(),desk);
    assert.equal(path,'cases/'+c.id+'/call');
    if (!data&&options.statusRequest) return options.statusRequest(signal);
    if (!data) return desk.voice.calls.status(c);
    return desk.voice.calls.request(c,data);
  };
  const call=new CallSession({env:b.env,time,api:send,notify:(k,v)=>events.push([k,k==='state'?v.phase:v])});
  t.after(async()=>{call.end();await drain();desk.store.db.close();});
  const start=async extra=>{await call.start({recipe:{},lang:'en',providers:false,...extra});await drain();};
  const finishVoice=async()=>{b.voices.at(-1)?.onend?.();await drain();time.advance(500);await drain();};
  const hear=async(text,score)=>{b.last.hear(result(text,score));time.advance(1200);await drain();};
  return {call,desk,c,b,events,time,requests,start,finishVoice,hear};
}

test('hands-free mock: no recognition during output, continuous edits, one booking, immediate release',async t=>{
  const {start,b,call,c,finishVoice,hear,desk}=integration(t);
  await start();assert.equal(call.phase,'Speaking');assert.equal(b.recognizers.length,0);
  await finishVoice();assert.equal(call.phase,'Listening');assert.ok(b.tracks[0].enabled);
  await hear('tomorrow');assert.equal(call.frame.kind,'slots');assert.equal(call.phase,'Speaking');
  assert.equal(b.tracks[0].enabled,false);assert.ok(b.last.aborted);
  b.last.hear(result('yes'));assert.equal(c.operations.length,0);
  await finishVoice();await hear('evening');
  await finishVoice();await hear('actually day after tomorrow morning');
  assert.equal(call.frame.kind,'confirm');assert.equal(c.operations.length,0);
  await finishVoice();await hear('yes');
  assert.equal(call.frame.kind,'verified');assert.equal(b.tracks[0].readyState,'ended');
  assert.equal(c.operations.length,1);assert.equal(desk.client('demo').snapshot(c.awb).next_attempt.slot,'morning');
  assert.match(b.voices.at(-1).text,/confirmed/);
  await finishVoice();assert.equal(call.active,false);
});

test('manual interrupt preempts speech, discards stale callbacks, and mute releases the track',async t=>{
  const {start,b,time,call,hear}=integration(t);await start();
  call.interrupt();assert.equal(b.voices[0].cancelled,true);
  time.advance(500);await drain();assert.equal(call.phase,'Listening');
  b.voices[0].onend();await drain();assert.equal(call.phase,'Listening');
  await hear('tomorrow afternoon');call.interrupt();time.advance(250);await drain();
  assert.equal(call.phase,'Listening');call.mute();assert.ok(b.last.aborted);
  assert.equal(b.tracks[0].readyState,'ended');
  await call.enableMic();time.advance(500);await drain();assert.equal(b.tracks.length,2);
  call.end();assert.equal(b.tracks[1].readyState,'ended');
});

test('silent calls prompt once, then politely disconnect without a write',async t=>{
  const {start,b,time,call,c,finishVoice}=integration(t);await start();await finishVoice();
  time.advance(15000);call.tick();await drain();assert.match(b.voices.at(-1).text,/still there/);
  await finishVoice();time.advance(17000);call.tick();await drain();
  assert.equal(b.tracks[0].readyState,'ended');assert.match(b.voices.at(-1).text,/Goodbye/);
  await finishVoice();assert.equal(call.active,false);assert.equal(call.reason,'silence');
  assert.equal(c.operations.length,0);assert.equal(b.voices.length,3);
});

test('permission denial stays usable by text and keypad, with no repeated mic request',async t=>{
  const {start,b,call,c,finishVoice}=integration(t,{permission:'denied'});
  await start();await finishVoice();assert.match(call.micNotice,/denied/);
  await call.send({action:'turn',source:'text',text:'tomorrow morning'});
  assert.equal(call.frame.kind,'confirm');await call.send({action:'key',digit:'1'});
  assert.equal(c.operations.length,1);assert.equal(b.requests.length,1);
  assert.equal(b.recognizers.length,0);
});

test('a timed-out status check shuts down audio and a second failure ends the session safely',async t=>{
  const {start,finishVoice,call,b,c,time}=integration(t,{statusRequest:signal=>new Promise((resolve,reject)=>{
    signal.addEventListener('abort',()=>reject(new Error('Connection timed out')),{once:true});
  })});
  await start();await finishVoice();assert.equal(call.phase,'Listening');
  call.tick();time.advance(5100);await drain();
  assert.equal(b.tracks[0].readyState,'ended');assert.equal(call.offline,true);
  call.tick();time.advance(5100);await drain();
  assert.equal(call.active,false);assert.equal(c.operations.length,0);
});

test('silencing the final goodbye never restarts the microphone or leaves the call open',async t=>{
  const {start,finishVoice,call,b,c,time}=integration(t);
  await start();await finishVoice();time.advance(14500);call.tick();await drain();
  await finishVoice();time.advance(16500);call.tick();await drain();
  assert.equal(call.closing,true);call.interrupt();await drain();
  assert.equal(call.reason,'silence');assert.equal(b.tracks[0].readyState,'ended');
  assert.equal(c.operations.length,0);assert.equal(call.active,false);
});

test('a private address turn closes the mic and no sensitive fields enter speech',async t=>{
  const {start,b,call,c,finishVoice,hear}=integration(t);
  await start();await finishVoice();await hear('I need to change my address');
  assert.equal(b.tracks[0].readyState,'ended');assert.equal(call.frame.privateText,true);
  await call.send({action:'turn',source:'text',text:'House 12, Lake Road, near North Gate, 600020'});
  assert.match(call.frame.privateReview,/North Gate/);
  await call.send({action:'key',digit:'1'});
  assert.equal(c.operations[0].action,'address_update');
  assert.doesNotMatch(b.voices.map(v=>v.text).join(' '),/Lake Road|North Gate|600020/);
});

test('contact numbers and spoken street details stay out of the browser transcript and HTTP requests',async t=>{
  const {start,b,c,call,finishVoice,hear,events,requests}=integration(t);
  await start();await finishVoice();
  await hear('My phone number is 90909 12345');
  assert.equal(b.tracks[0].readyState,'ended');assert.match(call.notice,/discarded/);
  assert.equal(c.messages.length,1);
  await call.enableMic();await drain();
  await call.send({action:'turn',source:'microphone',text:'Flat 9, Lake Road, near Solar Gate, 600020'});
  assert.equal(call.frame.privateText,true);assert.equal(b.tracks[1].readyState,'ended');
  assert.doesNotMatch(JSON.stringify({events,requests}),/90909|12345|Lake Road|Solar Gate|600020/);
  await call.send({action:'turn',source:'text',text:'Please STOP for 90909 12345'});
  assert.equal(call.reason,'stopped');assert.doesNotMatch(JSON.stringify(requests),/90909/);
});

test('on-device only stays private across a language switch without a speech pack',async t=>{
  const {start,b,call,finishVoice}=integration(t,{pack:'available'});
  await start({onDevice:true});await finishVoice();
  assert.equal(b.last.processLocally,true);
  b.env.SpeechRecognition.available=async()=> 'downloadable';
  await call.send({action:'language',lang:'ta'});await finishVoice();
  assert.equal(b.recognizers.length,1);assert.equal(b.tracks[0].readyState,'ended');
  assert.match(call.micNotice,/speech pack/);assert.equal(call.phase,'Text mode');
});

test('headset interruption cancels speech before resuming recognition, without listening to playback',async t=>{
  const {start,b,call,time}=integration(t);
  await start({interruptible:true});call.mic.level=()=>.15;
  assert.equal(b.recognizers.length,0);
  time.advance(480);call.tick();time.advance(220);call.tick();await drain();
  assert.ok(b.voices[0].cancelled);assert.equal(b.recognizers.length,0);
  time.advance(200);await drain();assert.equal(call.phase,'Listening');
  assert.equal(b.recognizers.length,1);
});

test('a real desk takeover and a spoken STOP both immediately disable automated listening',async t=>{
  const a=integration(t),b=integration(t);
  await a.start();await a.finishVoice();await a.desk.ops(a.c.id,'take','Dispatch');await a.call.poll();
  assert.equal(a.call.active,false);assert.equal(a.call.reason,'human');
  assert.equal(a.b.tracks[0].readyState,'ended');
  await b.start();await b.finishVoice();await b.hear('STOP');
  assert.equal(b.b.tracks[0].readyState,'ended');assert.equal(b.call.active,false);
  assert.equal(b.c.state,'stopped');assert.equal(b.c.operations[0].action,'opt_out');
  assert.equal(b.b.voices.length,1);
});

test('an uncertain confirmation stays an editable draft and cannot trigger a booking',async t=>{
  const {start,finishVoice,hear,c,call,events}=integration(t);
  await start();await finishVoice();await hear('tomorrow morning');await finishVoice();await hear('yes',.17);
  assert.equal(c.operations.length,0);assert.equal(call.editing,true);
  assert.deepEqual(events.filter(([k])=>k==='draft').at(-1),['draft','yes']);
  await call.send({action:'turn',source:'text',text:'actually tomorrow afternoon'});
  assert.equal(call.frame.kind,'confirm');assert.equal(c.proposal.payload.slot,'afternoon');
});

test('a lost continuation after a clear yes leaves it in review instead of booking',async t=>{
  const {start,finishVoice,hear,c,call,b,time}=integration(t);
  await start();await finishVoice();await hear('tomorrow morning');await finishVoice();
  b.last.hear(result('yes'));time.advance(500);b.last.onspeechstart();
  b.last.onspeechend();b.last.onend();time.advance(1600);await drain();
  assert.equal(c.operations.length,0);assert.equal(call.phase,'Check transcript');
});

test('an explicit STOP with a low score ends contact instead of asking to approve the opt-out',async t=>{
  for (const stop of ['STOP!', 'Please stop', 'स्टॉप', 'ஸ்டாப்']) {
    const {start,finishVoice,hear,c,call,b}=integration(t);
    await start();await finishVoice();await hear('tomorrow morning');await finishVoice();
    await hear(stop,.1);
    assert.equal(call.reason,'stopped');assert.equal(b.tracks[0].readyState,'ended');
    assert.deepEqual(c.operations.map(o=>o.action),['opt_out']);
  }
});

test('pending payment suspends recognition and success resumes listening before confirmation',async t=>{
  const {start,finishVoice,hear,c,call,b}=integration(t,{brand:'Nila Home'});
  await start();await finishVoice();await hear('tomorrow evening');
  const pay=payment=>call.send({action:'payment',payment,version:call.frame.payment.version});
  await pay('start');await finishVoice();assert.equal(call.phase,'Payment paused');
  assert.equal(b.tracks[0].enabled,false);assert.ok(b.last.aborted);
  await pay('success');assert.equal(call.frame.kind,'confirm');assert.equal(c.operations.length,0);
  await finishVoice();assert.equal(call.phase,'Listening');await hear('confirm');
  assert.equal(c.operations.length,1);assert.equal(c.operations[0].phase,'verified');
});
