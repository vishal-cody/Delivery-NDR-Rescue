import {EnglishInput,supportsEnglish} from './offline-speech.js';

// This adapter owns a live input track, never a recording. No microphone
// bytes are copied into HTTP requests. Web Speech may use a browser service.
export function inputSupport(env=window,locale='en-IN') {
  if (!env.isSecureContext) return 'Microphone access needs localhost or HTTPS.';
  if (!env.navigator?.mediaDevices?.getUserMedia) return 'This browser cannot open a microphone here.';
  if (!supportsEnglish(env,locale)&&!(env.SpeechRecognition||env.webkitSpeechRecognition))
    return 'Speech recognition is unavailable for this language. Try English, type or use the keypad.';
  return '';
}

export async function localSpeech(env,locale) {
  const Recognition=env.SpeechRecognition||env.webkitSpeechRecognition;
  if (!Recognition?.available||!('processLocally' in Recognition.prototype)) return false;
  let timer;
  try {
    return await Promise.race([
      Recognition.available({langs:[locale],processLocally:true}).then(status=>status==='available'),
      new Promise(resolve=>{timer=setTimeout(()=>resolve(false),1400);})
    ]);
  } catch {return false;}
  finally {clearTimeout(timer);}
}

export function inputError(error) {
  const code=error?.error||error?.name||error;
  if (['NotAllowedError','SecurityError','not-allowed','service-not-allowed'].includes(code))
    return 'Microphone or recognition permission denied. Allow it in site settings or continue by text.';
  if (code==='network') return 'The browser speech connection is unavailable. Retry the mic, switch to on-device English or type.';
  if (code==='engine') return 'On-device English could not start. Check the connection to Relay and retry the mic, or type.';
  if (code==='language-not-supported') return 'This speech language is unavailable. Choose another language or type.';
  if (code==='local') return 'No installed speech pack for this language. On-device only is still selected.';
  if (['NotFoundError','NotReadableError','audio-capture'].includes(code))
    return 'Microphone unavailable. Check your device or use text.';
  return 'Speech recognition stopped. Retry the microphone or use text.';
}

export function meter(context,node) {
  if (!context?.createAnalyser||!node) return;
  const analyser=context.createAnalyser();
  analyser.fftSize=512;analyser.smoothingTimeConstant=0.65;
  node.connect(analyser);
  const data=new Uint8Array(analyser.fftSize);
  return {level() {
    analyser.getByteTimeDomainData(data);
    let sum=0;
    for(const v of data) sum+=((v-128)/128)**2;
    return Math.sqrt(sum/data.length);
  },disconnect(){analyser.disconnect();}};
}

const realClock={set:(fn,ms)=>setTimeout(fn,ms),clear:id=>clearTimeout(id)};
export class Microphone {
  constructor(events,env=window,clock=realClock) {
    this.events=events;this.env=env;this.clock=clock;this.epoch=0;this.stream=null;this.current=null;
    this.english=new EnglishInput(env,clock);
  }
  get ready() {return this.track?.readyState==='live';}
  level() {return this.track?.enabled?this.analyser?.level()||0:0;}
  enable(enabled) {if (this.track) this.track.enabled=!!enabled;}
  async open(context,locale='en-IN') {
    this.close(this.english.loaded&&supportsEnglish(this.env,locale));
    const token=this.epoch;
    const issue=inputSupport(this.env,locale);
    if (issue) {this.close();this.events.error(issue);return false;}
    try {
      const stream=await this.env.navigator.mediaDevices.getUserMedia({
        video:false,audio:{echoCancellation:true,noiseSuppression:true,autoGainControl:true,channelCount:1}
      });
      if (token!==this.epoch) {for(const track of stream.getTracks()) track.stop();return false;}
      this.stream=stream;this.track=stream.getAudioTracks()[0];
      if (!this.ready) throw new Error('No active microphone');
      this.enable(false);
      this.track.onended=()=>{if(token===this.epoch)this.fail('audio-capture');};
      if (context?.createMediaStreamSource) {
        try {
          this.context=context;
          this.source=context.createMediaStreamSource(stream);
          this.analyser=meter(context,this.source); // No connection to speakers.
        } catch {this.analyser=null;}
      }
      return true;
    } catch (error) {
      if (token===this.epoch) this.fail(error);
      return false;
    }
  }
  fail(reason) {this.close();this.events.error(inputError(reason));}
  close(keepModel=false) {
    ++this.epoch;
    this.pause();
    if (!keepModel) this.english.close();
    if (this.track) this.track.onended=null;
    this.stream?.getTracks().forEach(t=>t.stop());
    this.source?.disconnect();this.analyser?.disconnect();
    this.stream=this.track=this.source=this.analyser=this.context=null;
  }
  pause() {
    const r=this.current;
    this.current=null;
    if (r) {
      this.clock.clear(r.timer);this.clock.clear(r.guard);
      try {r.api.abort();} catch {}
    }
    this.enable(false);
  }
  prepareEnglish(locale) {
    if (!this.source||!supportsEnglish(this.env,locale)) return Promise.resolve(false);
    return this.english.prepare(this.context);
  }
  listenEnglish(hold) {
    if (!this.ready||!this.english.loaded) return false;
    this.pause();
    const r=this.current={api:{abort:()=>this.english.cancel()},hold,partial:''};
    const broken=()=>{
      if (this.current!==r) return;
      this.pause();
      if (r.partial) this.events.uncertain(r.partial);
      else this.fail('engine');
    };
    const result=data=>{
      if (this.current!==r) return;
      if (data.type==='partial') {
        r.partial=data.text;this.events.partial(data.text);return;
      }
      if (data.type!=='final') return;
      this.pause();
      if (!data.text) this.events.idle('');
      else if (data.review||data.text.length>420) this.events.uncertain(data.text);
      else this.events.final(data.text,data.confidence);
    };
    try {
      const flush=this.english.listen(this.context,this.source,hold,result,broken);
      r.release=()=>{
        if (this.current!==r) return;
        this.enable(false);flush();
      };
      r.guard=this.clock.set(r.release,30000);
      this.enable(true);
      return true;
    } catch {broken();return false;}
  }
  listen({locale,local=false,hold=false}) {
    if (!this.ready) return false;
    this.pause();
    const Recognition=this.env.SpeechRecognition||this.env.webkitSpeechRecognition;
    let api;
    try {api=new Recognition();} catch (err) {this.fail(err);return false;}
    if (local&&!('processLocally' in api)) {this.fail('local');return false;}
    const r=this.current={api,hold,final:'',partial:'',ended:false,confidence:undefined,continuation:false};
    const live=()=>this.current===r;
    const later=(callback,ms)=>{
      this.clock.clear(r.timer);
      r.timer=this.clock.set(()=>{if(live())callback();},ms);
    };
    const finish=()=>{
      if (!live()||r.hold) return;
      this.pause();
      if (r.partial||!r.final) this.events.idle([r.final,r.partial].filter(Boolean).join(' '));
      else if (r.continuation||r.confidence!==undefined&&r.confidence<0.55) this.events.uncertain(r.final);
      else this.events.final(r.final,r.confidence);
    };
    const flush=()=>{
      if (!live()||r.hold) return;
      if (!r.ended) {
        try {api.stop();} catch {}
        if (live()&&!r.ended) later(finish,1400);
      } else finish();
    };
    // One result list per listening interval. Re-reading the list rather than
    // appending result events prevents duplicated confirmations on mobile.
    api.onresult=e=>{
      if (!live()) return;
      const results=Array.from(e.results);
      const join=xs=>xs.map(x=>x[0]?.transcript?.trim()).filter(Boolean).join(' ');
      const complete=results.filter(x=>x.isFinal);
      if (join(complete)!==r.final) r.continuation=false;
      r.final=join(complete);r.partial=join(results.filter(x=>!x.isFinal));
      const scores=complete.map(x=>x[0]?.confidence).filter(x=>Number.isFinite(x)&&x>=0&&x<=1);
      r.confidence=scores.length?Math.min(...scores):undefined;
      this.events.partial([r.final,r.partial].filter(Boolean).join(' '));
      this.clock.clear(r.timer);
      if (!r.hold) {
        // Debounce speech boundaries, including a customer's "yes ... actually".
        if (r.partial) later(flush,2500);
        else later(finish,r.released?180:1150);
      }
    };
    api.onspeechstart=()=>{
      if (!live()) return;
      // A second utterance after "yes" may be a correction. If it is lost
      // before a new final result arrives, leave the first part for review.
      if (r.final) r.continuation=true;
      this.clock.clear(r.timer);this.events.activity?.();
    };
    api.onspeechend=()=>{
      if(live()&&!r.hold) later(r.partial||!r.final?flush:finish,r.released?140:1050);
    };
    api.onend=()=>{
      if (!live()) return;
      r.ended=true;
      if (r.hold) return;
      if (r.final||r.partial) later(finish,r.released?100:650);
      else finish();
    };
    api.onerror=e=>{
      if (!live()) return;
      if (e.error==='network') {
        const draft=[r.final,r.partial].filter(Boolean).join(' ');
        this.pause();
        // Do not send "yes" if the service lost the rest of the sentence.
        if (draft) this.events.uncertain(draft);
        else if (r.hold||!this.events.retry?.()) this.fail(e);
      } else if (e.error==='no-speech'||e.error==='aborted') {
        r.ended=true;
        if (!r.hold) finish();
      } else this.fail(e);
    };
    r.release=()=>{
      if (!live()||!r.hold) return;
      r.hold=false;r.released=true;flush();
    };
    r.guard=this.clock.set(()=>{if(live()){r.hold=false;flush();}},30000);
    try {
      api.lang=locale;api.interimResults=true;api.continuous=true;api.maxAlternatives=1;
      if (local) api.processLocally=true;
      this.enable(true);
      try {api.start(this.track);}
      catch (e) {if(e.name!=='TypeError')throw e;api.start();}
      return true;
    } catch (error) {this.fail(error);return false;}
  }
  release() {this.current?.release();}
}

// Silence is measured across browser restarts, not reset on every empty
// recognition result. A real partial or final turn starts a new interval.
export class Silence {
  constructor() {this.reset();}
  reset() {this.since=null;this.warned=false;}
  begin(now) {this.since??=now;}
  activity(now) {this.since=now;this.warned=false;}
  check(now) {
    if (this.since===null||now-this.since<(this.warned?16000:14000)) return;
    this.since=null;
    if (this.warned) return 'goodbye';
    this.warned=true;
    return 'still';
  }
}

// Optional headset interruption uses local energy only. Recognition is
// stopped for the entire playback, even when this detector is armed.
export class Interruption {
  reset() {this.first=undefined;}
  hearsSpeech(level,now) {
    if (level<0.07) {this.reset();return false;}
    this.first??=now;
    if (now-this.first<170) return false;
    this.reset();return true;
  }
}
