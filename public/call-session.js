import {Microphone,Silence,Interruption,localSpeech,inputSupport} from './listening.js';
import {supportsEnglish} from './offline-speech.js';
import {CallSpeaker} from './output.js';
import {dataKind,explicitStop as optOut} from './call-privacy.js';

const states={verified:'Instruction verified',review:'The delivery desk will check this case.',closed:'Call ended',
  human:'A person has taken over.',stopped:'Opted out · contact blocked',timeout:'Call time limit reached',
  silence:'Call ended after silence',hangup:'Call ended',navigation:'Call ended',error:'Connection lost'};
const clock={now:()=>Date.now(),set:(fn,ms)=>setTimeout(fn,ms),clear:id=>clearTimeout(id)};

// No DOM dependencies. Each new turn invalidates old audio, partial recognition
// and pending resume timers. Closing a call also invalidates late network work.
export class CallSession {
  constructor({api,notify,env=window,time=clock}) {
    this.emit=notify;this.env=env;this.time=time;this.epoch=0;this.listenRevision=0;
    // A dead status request must not leave the microphone listening forever.
    // The speaker has its own shorter abort window with a browser fallback.
    this.api=async (path,body,retried=false,signal)=>{
      if (signal) return api(path,body,retried,signal);
      const controller=new AbortController();
      const timeout=!body&&path.endsWith('/call')?5000:15000;
      const id=time.set(()=>controller.abort(),timeout);
      try {return await api(path,body,retried,controller.signal);}
      finally {time.clear(id);}
    };
    this.active=false;this.phase='idle';this.auto=true;this.volume=0.9;
    this.silence=new Silence();this.barge=new Interruption();
    this.mic=new Microphone({
      error:message=>{
        this.held=this.requesting=this.loading=false;this.clearTimer();this.emit('partial','');
        this.micNotice=message;this.input='Text mode';this.idleState();
      },
      retry:()=>{
        if (!this.auto||this.blocked()||this.busy||this.playing||this.editing||this.retries>=2) return false;
        const delay=[450,1200][this.retries++];
        this.input='Reconnecting mic';this.micNotice=`Retrying browser speech (${this.retries}/2)…`;
        this.resume(delay);
        return true;
      },
      activity:()=>this.silence.activity(this.time.now()),
      partial:text=>{
        this.silence.activity(this.time.now());
        this.emit('partial',dataKind(text)?'Private details hidden':text);
      },
      idle:partial=>{
        this.emit('partial','');this.held=false;
        if (partial) this.checkTranscript(partial);
        else this.resume(420);
      },
      uncertain:text=>{
        if (optOut.test(text.trim())) this.send({action:'key',digit:'9'});
        else this.checkTranscript(text);
      },
      final:(text,confidence)=>{
        this.held=false;this.emit('partial','');
        this.send({action:'turn',source:'microphone',text,confidence});
      }
    },env,time);
    this.speaker=new CallSpeaker({
      started:label=>{
        this.audio=label;this.speakingAt=this.time.now();this.barge.reset();
        if (this.interruptible&&!this.blocked()) this.mic.enable(true);
        this.setPhase('Speaking');
      },
      word:(offset,points)=>this.emit('word',{offset,points})
    },env);
  }
  setPhase(value) {this.phase=value;this.emit('state',this);}
  update() {this.emit('state',this);}
  path() {return 'cases/'+this.id+'/call';}
  payload(fields) {return {...fields,session:this.frame.session,step:this.frame.step};}
  valid(epoch) {return this.active&&epoch===this.epoch;}
  blocked() {return !this.active||this.closing||this.frame?.ended||this.frame?.privateText||this.frame?.payment?.pending;}
  async start({caseId,recipe,lang='en',providers=false,microphone=true,onDevice=false,auto=true,interruptible=false,reminder=false}) {
    if (this.active) return;
    const epoch=++this.epoch;
    Object.assign(this,{active:true,busy:true,editing:false,frame:null,case:null,id:null,held:false,auto,
      interruptible,onDevice,notice:'',micNotice:'',input:'Text mode',audio:'Speaker ready',offline:false,closing:false,
      startedAt:this.time.now(),statusAt:0,checking:false,locales:new Map(),failures:0,
      initialLocale:lang==='en'?'en-IN':lang,loading:false,retries:0});
    this.silence.reset();
    this.emit('reset');this.setPhase('Connecting');
    this.speaker.prime();
    // An invitation may have been cancelled by chat or desk takeover.
    // Get the server's acknowledgement before opening the microphone.
    if (microphone&&!reminder) this.enableMic();
    try {
      const id=caseId||(await this.api('demo',{...recipe,lang})).id;
      if (!this.valid(epoch)) return;
      this.id=id;
      const info=await this.api('cases/'+id);
      if (!this.valid(epoch)) return;
      this.case=info;
      const next=await this.api(this.path(),{action:'start',lang,providers,revision:info.messages.length,
        ...(reminder?{reminder:true}:{})});
      if (!this.valid(epoch)) {
        this.api('cases/'+id+'/call',{action:'end',reason:'hangup',session:next.session,step:next.step}).catch(()=>{});
        return;
      }
      if (microphone&&reminder) this.enableMic();
      this.accept(next);
    } catch(err) {if(this.valid(epoch)) this.end('error',err.message||'Could not start this call.');}
  }
  async enableMic() {
    if (this.blocked()||this.requesting||this.mic.ready||this.offline) return;
    const locale=this.frame?.language||this.initialLocale;
    this.retries=0;this.modelFailed=false;
    this.requesting=true;this.input='Awaiting permission';this.micNotice='';this.update();
    const ok=await this.mic.open(this.speaker.prime(),locale);
    if (!ok||!this.active||!this.mic.ready) return;
    this.requesting=false;this.input='Mic ready';
    if (this.blocked()) return this.mute();
    if (supportsEnglish(this.env,locale)) this.warmEnglish(locale);
    if (!this.busy&&!this.playing) this.resume();
    else this.update();
  }
  async warmEnglish(locale) {
    if (this.loading) return this.preparing;
    const token=this.mic.epoch;
    this.loading=!this.mic.english.loaded;
    if (this.loading) this.input='Loading English';
    this.preparing=this.mic.prepareEnglish(locale);
    const ok=await this.preparing;
    if (token!==this.mic.epoch) return false;
    this.loading=false;this.modelFailed=!ok;
    if (this.input==='Loading English') this.input=ok?'On-device English':'Mic ready';
    if (!this.auto&&!this.held) this.idleState();
    else this.update();
    return ok;
  }
  mute() {
    ++this.listenRevision;this.loading=false;this.clearTimer();
    this.held=this.requesting=false;this.mic.close();this.silence.reset();
    this.emit('partial','');this.input='Mic off';this.micNotice='';
    this.idleState();
  }
  setAuto(value) {
    this.auto=value;this.held=false;this.pauseInput();this.silence.reset();
    if (!this.busy&&!this.playing) this.resume();
    else this.update();
  }
  setVolume(value) {
    this.volume=value;this.speaker.setVolume(value);
    if (!value&&this.playing) this.interrupt();
    this.update();
  }
  clearTimer() {this.time.clear(this.timer);this.timer=undefined;}
  pauseInput() {
    ++this.listenRevision;
    this.clearTimer();this.mic.pause();this.barge.reset();
    if (this.mic.ready) this.input=this.loading?'Loading English':'Mic paused';
    this.emit('partial','');
  }
  checkTranscript(text) {
    if (dataKind(text)) return this.discardPrivate();
    this.held=false;this.pauseInput();this.silence.reset();this.editing=true;
    this.notice='Please check what I heard. Edit or send it before we continue.';
    this.emit('draft',text);this.setPhase('Check transcript');
  }
  discardPrivate() {
    this.editing=false;this.emit('draft','');
    this.notice='Private details discarded. Use fictional addresses by text only. Never share contact details or payment codes.';
    this.mute();
  }
  edit(hasText) {
    if (!this.active||this.editing===hasText) return;
    this.editing=hasText;
    if (hasText) {this.pauseInput();this.silence.reset();this.idleState();}
    else {this.notice='';if(!this.busy&&!this.playing)this.resume();}
  }
  idleState() {
    if (!this.active||this.playing||this.busy) return this.update();
    if (this.frame?.privateText) return this.setPhase('Private text');
    if (this.frame?.payment?.pending) return this.setPhase('Payment paused');
    if (this.editing||!this.mic.ready) return this.setPhase(this.requesting?'Allow microphone':'Text mode');
    if (this.loading) return this.setPhase('Loading English');
    this.setPhase(this.auto?'Ready':'Hold to talk');
  }
  resume(delay=260) {
    this.clearTimer();
    if (this.blocked()||this.busy||this.playing||!this.frame||!this.auto||this.editing||!this.mic.ready) return this.idleState();
    const epoch=this.epoch;
    this.setPhase('Ready');
    this.timer=this.time.set(()=>{if(this.valid(epoch))this.listen(false);},delay);
  }
  async listen(hold) {
    if (this.blocked()||this.busy||this.playing||!this.frame||!this.mic.ready||this.editing) return;
    const epoch=this.epoch,locale=this.frame.language,revision=++this.listenRevision;
    const valid=()=>this.valid(epoch)&&revision===this.listenRevision&&!this.blocked()&&!this.busy&&!this.playing&&
      this.mic.ready&&!this.editing&&(hold?this.held:this.auto)&&this.frame.language===locale;
    const bundled=supportsEnglish(this.env,locale);
    if (bundled&&!this.modelFailed) {
      if (!this.mic.english.loaded) {
        this.setPhase('Loading English');
        await this.warmEnglish(locale);
      }
      if (!valid()) return;
      if (this.mic.english.loaded) {
        this.input='On-device English';this.micNotice='';
        if (this.mic.listenEnglish(hold)) {
          this.silence.begin(this.time.now());this.setPhase('Listening');
        }
        return;
      }
    }
    if (inputSupport(this.env,locale)||!(this.env.SpeechRecognition||this.env.webkitSpeechRecognition)) {
      this.mic.fail(bundled?'engine':'language-not-supported');return;
    }
    if (!this.locales.has(locale)) this.locales.set(locale,localSpeech(this.env,locale));
    const local=await this.locales.get(locale);
    if (!valid()) return;
    if (this.onDevice&&!local) {this.mic.fail(bundled?'engine':'local');return;}
    this.micNotice=bundled&&!local?'On-device English unavailable. Using browser speech.':'';
    this.input=local?'On-device mic':'Browser mic';
    if (!this.mic.listen({locale,local,hold})) return;
    this.silence.begin(this.time.now());this.setPhase('Listening');
  }
  push() {
    if (this.blocked()||!this.mic.ready||this.busy||this.editing||this.held) return;
    if (this.playing) this.interrupt(false);
    this.pauseInput();this.silence.reset();this.held=true;
    this.listen(true);
  }
  release() {
    if (!this.held) return;
    this.held=false;
    if (this.mic.current) this.mic.release();
    else this.resume();
  }
  accept(frame) {
    this.frame=frame;this.busy=false;this.offline=false;this.failures=0;this.retries=0;
    this.notice='';this.silence.reset();this.held=false;
    if (frame.ended||frame.privateText) this.mute();
    else this.pauseInput();
    if (this.mic.ready&&!this.loading&&!this.modelFailed&&!this.mic.english.loaded&&supportsEnglish(this.env,frame.language))
      this.warmEnglish(frame.language);
    this.emit('frame',frame);
    if (frame.ended&&!frame.prompt) {this.end(frame.kind);return;}
    this.play(frame);
  }
  async send(fields) {
    if (!this.active||!this.frame) return;
    const stop=fields.action==='key'&&fields.digit==='9'||fields.action==='turn'&&optOut.test(fields.text.trim());
    if ((this.busy||this.frame.ended||this.closing)&&!stop) return;
    const kind=fields.action==='turn'&&dataKind(fields.text);
    if (kind&&/\bstop\b|unsubscribe|opt[ -]?out|do(?:n['’]?t| not) (?:contact|call|message)|स्टॉप|ஸ்டாப்|நிறுத்து/iu.test(fields.text))
      return this.send({action:'key',digit:'9'});
    if (kind==='contact') return this.discardPrivate();
    if (kind==='address'&&fields.source==='microphone') {
      this.mute();
      fields={action:'turn',source:'microphone',text:'I need to correct my address'};
    }
    const epoch=++this.epoch;
    this.pauseInput();this.speaker.stop();this.silence.reset();this.emit('word',null);
    this.playing=false;this.held=false;this.busy=true;this.editing=false;this.notice='';
    if (stop) this.mute();
    const customer=fields.action==='turn'?fields.text:fields.action==='key'?
      this.frame.keys.find(k=>k.digit===fields.digit)?.label:undefined;
    if (customer) {
      const privateText=!!kind||this.frame.privateText;
      this.emit('customer',{text:privateText?'':customer,privateText,source:fields.source});
    }
    this.emit('draft','');this.setPhase(stop?'Opting out':'Thinking');
    try {
      const next=await this.api(this.path(),this.payload(fields));
      if (this.valid(epoch)) this.accept(next);
    } catch(err) {
      if (!this.valid(epoch)) return;
      if (err.status===422&&!stop) {
        this.busy=false;this.notice='That input needs review. Please try again by text.';this.mute();return;
      }
      // A lost response can hide a committed action. Never auto-replay a turn.
      this.end('error',stop?'Opt-out could not be verified. Check this case in the desk.':
        'The case changed or the reply was interrupted. Check its saved status in the desk.');
    }
  }
  async play(frame=this.frame,localNotice='') {
    if (!this.active||!frame||this.busy||this.closing&&localNotice!=='goodbye') return;
    const epoch=++this.epoch;
    this.pauseInput();this.playing=true;
    this.audio=this.volume?(frame.canSpeak?'Preparing voice':'Browser voice'):'Speaker off';
    this.setPhase('Thinking');
    const result=await this.speaker.speak(frame,signal=>this.api(this.path(),this.payload({action:'speech'}),false,signal));
    if (!this.valid(epoch)) return;
    this.playing=false;this.mic.enable(false);this.emit('word',null);
    if (result==='expired') return this.end('error','This case changed. Check the conversation in the desk.');
    if (result==='blocked'||result==='unavailable') {
      this.audio=result==='blocked'?'Playback blocked':'Voice unavailable';
      this.notice='Follow the transcript or press Replay to try sound again.';
    }
    if (localNotice==='goodbye') return this.end('silence');
    if (frame.ended) return this.end(frame.kind);
    this.resume();
  }
  interrupt(resume=true) {
    if (!this.active||!this.playing) return;
    ++this.epoch;this.playing=false;this.speaker.stop();this.mic.enable(false);this.emit('word',null);
    if (this.closing) return this.end('silence');
    if (this.frame?.ended) return this.end(this.frame.kind);
    if (resume) this.resume(160);
  }
  async poll() {
    if (!this.active||this.checking||this.busy||!this.frame||this.frame.ended) return;
    this.checking=true;
    const epoch=this.epoch,step=this.frame.step;
    try {
      const state=await this.api(this.path());
      if (!this.valid(epoch)||this.busy||step!==this.frame.step) return;
      if (!state.active||state.step!==step) {
        const reason=state.state==='human'?'human':state.state==='stopped'?'stopped':'error';
        this.end(reason,reason==='error'?'This case changed outside the call. Review it in the desk.':undefined);
      } else {
        this.failures=0;
        if (this.offline) {this.offline=false;this.notice='Reconnected. Enable the microphone to continue.';this.update();}
      }
    } catch {
      if (this.valid(epoch)) {
        this.offline=true;this.notice='Checking the connection. Microphone paused.';
        this.mute();if(this.playing)this.interrupt();
        if (++this.failures>=2) this.end('error');
      }
    } finally {this.checking=false;}
  }
  tick() {
    if (!this.active) return;
    const now=this.time.now();
    if (now-this.startedAt>9*60000) return this.end('timeout');
    if (now-this.statusAt>=1800) {this.statusAt=now;this.poll();}
    if (this.phase==='Speaking'&&this.interruptible&&this.mic.ready&&
        now-this.speakingAt>420&&this.barge.hearsSpeech(this.mic.level(),now)) return this.interrupt();
    if (this.blocked()||this.playing||this.busy||!this.auto||!this.mic.ready||this.editing||this.held) return;
    const key=this.silence.check(now);
    if (!key) return;
    const prompt=this.frame[key];
    this.emit('hint',{prompt,language:this.frame.language});
    if (key==='goodbye') {this.closing=true;this.mute();}
    this.play({prompt,language:this.frame.language,canSpeak:false},key);
  }
  end(reason='hangup',message) {
    if (!this.active) return;
    ++this.epoch;this.active=this.busy=this.held=this.requesting=this.playing=false;
    this.clearTimer();this.mic.close();this.speaker.close();this.silence.reset();
    this.input='Mic off';this.micNotice='';this.endedAt=this.time.now();
    if (this.frame?.session) {
      const detail=['hangup','silence','timeout','navigation','error'].includes(reason)?reason:'hangup';
      this.api(this.path(),this.payload({action:'end',reason:detail})).catch(()=>{});
    }
    this.emit('partial','');this.emit('word',null);
    this.notice=message||states[reason]||'Call ended';
    this.reason=reason;this.setPhase('Ended');
  }
}
