import {audioBytes,selectVoice} from './playback.js';
import {meter} from './listening.js';

// Only safe server-rendered prompts are accepted here. The caller never
// supplies conversation history, an address read-back or a microphone blob.
export class CallSpeaker {
  constructor(events,env=window) {
    this.events=events;this.env=env;this.volume=0.9;this.clips=new WeakMap();
  }
  prime() {
    const AudioContext=this.env.AudioContext||this.env.webkitAudioContext;
    try {
      if (!this.context&&AudioContext) this.context=new AudioContext();
      if (this.context?.state==='suspended') this.context.resume().catch(()=>{});
      this.env.speechSynthesis?.getVoices();
    } catch {}
    return this.context;
  }
  setVolume(value) {
    this.volume=Math.min(1,Math.max(0,value));
    if (this.job?.gain) this.job.gain.gain.value=this.volume;
    if (this.job?.audio) this.job.audio.volume=this.volume;
    if (this.job?.utterance) this.job.utterance.volume=this.volume;
  }
  level() {
    const j=this.job;
    if (!j) return 0;
    if (j.buffer) {
      const elapsed=j.context.currentTime-j.start;
      while(j.index+1<j.times.length&&j.times[j.index+1]<=elapsed) j.index++;
      if (j.index>=0&&j.index!==j.drawn) {
        j.drawn=j.index;this.events.word?.(j.index,true);
      }
      return j.meter?.level()||0;
    }
    return j.pulse?Math.max(0,1-(Date.now()-j.pulse)/280)*0.2:0;
  }
  stop(result='interrupted') {
    const j=this.job;
    if (!j) return;
    this.job=null;
    clearTimeout(j.watch);clearTimeout(j.fetchTimer);
    j.abort.abort();
    if (j.utterance) this.env.speechSynthesis?.cancel();
    if (j.audio) {j.audio.pause();URL.revokeObjectURL(j.audio.src);}
    if (j.buffer) {try {j.buffer.stop();} catch {} j.buffer.disconnect();}
    j.meter?.disconnect();j.gain?.disconnect();
    j.resolve(result);
  }
  close() {
    this.stop();
    if (this.context) this.context.close().catch(()=>{});
    this.context=null;this.clips=new WeakMap();
  }
  async speak(frame,remote) {
    this.stop();
    if (!frame.prompt||!this.volume) return 'silent';
    let done;
    const answer=new Promise(resolve=>{done=resolve;});
    const job=this.job={resolve:done,abort:new AbortController(),context:this.context,index:-1};
    const current=()=>this.job===job;
    const finish=state=>{if(current())this.stop(state);};
    const begin=label=>{
      if (!current()) return;
      this.events.started(label);
      clearTimeout(job.watch);
      job.watch=setTimeout(()=>finish('unavailable'),Math.max(16000,frame.prompt.length*180+4000));
    };
    const browser=reason=>{
      if (!current()) return;
      const {speechSynthesis:synth,SpeechSynthesisUtterance:Utterance}=this.env;
      if (!synth||!Utterance) return finish('unavailable');
      try {
        const u=job.utterance=new Utterance(frame.prompt);
        u.lang=frame.language;u.volume=this.volume;u.rate=1;
        const selected=selectVoice(synth.getVoices(),u.lang);
        if (selected) u.voice=selected;
        job.watch=setTimeout(()=>finish('blocked'),4000);
        u.onstart=()=>{job.pulse=Date.now();begin(reason?reason+' · Browser voice':'Browser voice');};
        u.onend=()=>finish('done');
        u.onerror=e=>finish(e.error==='not-allowed'?'blocked':'unavailable');
        u.onboundary=e=>{if(current()){job.pulse=Date.now();this.events.word?.(e.charIndex,false);}};
        synth.speak(u);
      } catch {finish('unavailable');}
    };
    const run=async()=>{
      if (!remote||!frame.canSpeak) return browser();
      let clip=this.clips.get(frame);
      if (!clip) {
        job.fetchTimer=setTimeout(()=>job.abort.abort(),7000);
        try {clip=await remote(job.abort.signal);}
        catch (err) {
          if ([401,403,404,409].includes(err.status)) return finish('expired');
          return browser('Voice service unavailable');
        } finally {clearTimeout(job.fetchTimer);}
        if (!current()) return;
        if (clip.state==='browser') return browser();
        if (clip.state!=='ready') return browser(clip.state==='limited'?'Voice limit reached':'Voice service unavailable');
        this.clips.set(frame,clip);
      }
      const label=(clip.cached?'Cached · ':'')+'ElevenLabs';
      job.times=clip.times||[];
      const bytes=audioBytes(clip.audio);
      const ctx=job.context;
      if (ctx?.state==='running'&&ctx.decodeAudioData) {
        try {
          const data=await ctx.decodeAudioData(bytes.buffer.slice(0));
          if (!current()) return;
          const source=job.buffer=ctx.createBufferSource();
          source.buffer=data;job.gain=ctx.createGain();job.gain.gain.value=this.volume;
          source.connect(job.gain);job.gain.connect(ctx.destination);
          job.meter=meter(ctx,source);
          source.onended=()=>finish('done');
          job.start=ctx.currentTime;source.start();begin(label);
          return;
        } catch {
          if (!current()) return;
          job.buffer?.disconnect();job.meter?.disconnect();job.gain?.disconnect();
          job.buffer=job.meter=job.gain=null;
        }
      }
      try {
        const a=job.audio=new this.env.Audio(URL.createObjectURL(new Blob([bytes],{type:'audio/mpeg'})));
        a.volume=this.volume;
        a.ontimeupdate=()=>{
          if (!current()) return;
          while(job.index+1<job.times.length&&job.times[job.index+1]<=a.currentTime) job.index++;
          if (job.index>=0) {job.pulse=Date.now();this.events.word?.(job.index,true);}
        };
        a.onended=()=>finish('done');
        a.onerror=()=>finish('unavailable');
        await a.play();begin(label);
      } catch (e) {if(e.name==='NotAllowedError')finish('blocked');else browser('Audio unavailable');}
    };
    run().catch(()=>finish('unavailable'));
    return answer;
  }
}
