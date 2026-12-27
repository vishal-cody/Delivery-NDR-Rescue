// Playback only. Microphone ownership stays in the recognition adapter.
// Alignment is per Unicode code point. Browser boundary events use UTF-16.
export const audioBytes=base64=>Uint8Array.from(atob(base64),s=>s.charCodeAt(0));
export function selectVoice(voices,lang,localOnly=false) {
  const candidates=voices.filter(v=>!localOnly||v.localService);
  const locale=v=>v.lang.replace('_','-').toLowerCase();
  const exact=candidates.filter(v=>locale(v)===lang.toLowerCase());
  const matching=candidates.filter(v=>locale(v).split('-')[0]===lang.toLowerCase().split('-')[0]);
  return exact.find(v=>v.localService)||exact[0]||matching.find(v=>v.localService)||matching[0];
}
export function transcript(v,esc) {
  const lines=[...v.prompt.matchAll(/\S+|\s+/gu)].map(m=>m[0].trim()?
    `<span data-offset="${m.index}" data-point="${Array.from(v.prompt.slice(0,m.index)).length}">${esc(m[0])}</span>`:m[0]).join('');
  return `<p lang="${esc(v.language)}" class="transcript">${lines}</p>`;
}
export function playbackTools(c) {
  const label=c.maySpeak?'Play reminder':'Play browser voice';
  return `<div class="playline"><button data-audio="toggle" class="playbutton">▶ ${label}</button>
    <button data-audio="restart" aria-label="Replay prompt" title="Replay prompt" disabled>↺</button>
    <input type="range" data-seek aria-label="Seek through voice prompt" min="0" max="100" step="0.05" value="0" disabled>
    <small data-clock>0:00</small></div>
    <div class="audiofoot"><small data-audiostatus role="status">${c.maySpeak?'Uses a cached clip or browser voice':'Uses voices available on this device'}</small>
    ${c.maySpeak?'<a rel="noreferrer" target="_blank" href="https://elevenlabs.io">elevenlabs.io</a>':''}</div>`;
}
const format=n=>Math.floor((n||0)/60)+':'+String(Math.floor((n||0)%60)).padStart(2,'0');
const key=c=>c?.voice?.active&&c.voice.mode==='demo'?c.id+'/'+c.voice.step:null;
export function createPlayer(root,api) {
  let job=null;
  const get=s=>root.querySelector(s);
  function update() {
    const j=job;
    if (!j||!get('[data-clock]')) return;
    get('[data-audio=toggle]').textContent=j.loading?'Loading…':j.playing?'Ⅱ  Pause':j.done?'▶ Replay':'▶ Play';
    get('[data-audio=toggle]').disabled=!!j.loading;
    get('[data-audio=restart]').disabled=!!j.loading;
    get('[data-audiostatus]').textContent=j.status;
    const a=j.audio;
    const seek=get('[data-seek]');
    seek.disabled=!a?.duration;
    if (a?.duration) {
      seek.max=a.duration;seek.value=a.currentTime;
      get('[data-clock]').textContent=format(a.currentTime)+' / '+format(a.duration);
    }
    const words=get('.transcript')?.querySelectorAll('span')||[];
    let active;
    if (j.playing||j.paused) {
      for (const word of words) {
        const {point,offset}=word.dataset;
        if (a?j.times?.[point]<=a.currentTime:Number(offset)<=j.boundary) active=word;
      }
    }
    for (const word of words) word.classList.toggle('speaking',word===active);
  }
  function stop() {
    const old=job;
    job=null;
    if (old?.utterance) window.speechSynthesis?.cancel();
    if (old?.audio) {old.audio.pause();URL.revokeObjectURL(old.audio.src);}
    old?.controller.abort();
  }
  function finish(j) {
    if (j!==job) return;
    Object.assign(j,{playing:false,paused:false,done:true});update();
  }
  function browser(j,reason) {
    if (j!==job) return;
    if (j.audio) {j.audio.pause();URL.revokeObjectURL(j.audio.src);j.audio=null;}
    j.loading=false;
    j.status=reason?reason+' · Browser voice':'Browser voice';
    if (!window.speechSynthesis||!window.SpeechSynthesisUtterance) {
      j.status='Voice unavailable here. Use the transcript and keypad.';return finish(j);
    }
    const s=j.utterance=new SpeechSynthesisUtterance(j.voice.prompt);
    s.lang=j.voice.language;
    const voices=speechSynthesis.getVoices();
    const exact=selectVoice(voices,s.lang);
    if (exact) s.voice=exact;
    s.onboundary=e=>{if (job===j) {j.boundary=e.charIndex;update();}};
    s.onend=()=>{if (j.utterance===s) finish(j);};
    s.onerror=e=>{
      if (job!==j||j.utterance!==s||['canceled','interrupted'].includes(e.error)) return;
      j.status='No compatible browser voice. Follow the transcript.';finish(j);
    };
    Object.assign(j,{playing:true,paused:false,done:false,boundary:-1});
    speechSynthesis.speak(s);update();
  }
  async function play(j) {
    if (j!==job) return;
    Object.assign(j,{done:false,playing:true,paused:false});
    update();
    try {await j.audio.play();}
    catch (err) {
      if (job!==j||err.name==='AbortError') return;
      if (err.name==='NotAllowedError') {
        j.playing=false;j.status='Audio ready. Press Play to continue.';update();
      } else browser(j,'Audio unavailable');
    }
  }
  async function start(c) {
    stop();
    const j=job={key:key(c),voice:c.voice,controller:new AbortController(),loading:true,status:'Preparing the voice prompt…'};
    update();
    if (!c.maySpeak) return browser(j);
    try {
      const result=await api('cases/'+c.id,{command:'speech',step:c.voice.step},false,j.controller.signal);
      if (job!==j) return;
      if (result.state==='browser') return browser(j);
      if (result.state!=='ready') return browser(j,result.state==='limited'?'Daily or room limit reached':'ElevenLabs unavailable');
      const bytes=audioBytes(result.audio);
      const url=URL.createObjectURL(new Blob([bytes],{type:'audio/mpeg'}));
      j.times=result.times;
      const a=j.audio=new Audio(url);
      a.onloadedmetadata=a.ontimeupdate=()=>{if (job===j) update();};
      a.onended=()=>finish(j);
      j.loading=false;
      j.status=(result.cached?'Cached':'Generated')+' · ElevenLabs'+(j.times.length?' · Timed transcript':'');
      await play(j);
    } catch {
      // Authorization, expired step or lost contact must not trigger speech.
      if (job===j) {j.loading=false;j.status='Reload this case before playing audio.';finish(j);}
    }
  }
  function control(cmd,c) {
    if (!key(c)) return;
    if (key(c)!==job?.key||!job?.audio&&!job?.utterance) return start(c);
    const j=job;
    if (j.loading) return;
    if (j.playing&&cmd==='toggle') {
      j.audio?j.audio.pause():speechSynthesis.pause();
      j.paused=true;j.playing=false;update();return;
    }
    if (j.audio) {
      if (cmd==='restart'||j.done) j.audio.currentTime=0;
      return play(j);
    }
    if (j.paused&&cmd!=='restart') {
      speechSynthesis.resume();j.paused=false;j.playing=true;update();
    } else {
      j.utterance=null;speechSynthesis.cancel();browser(j);
    }
  }
  root.addEventListener('input',e=>{
    if (e.target.matches('[data-seek]')&&job?.audio) {
      job.audio.currentTime=Number(e.target.value);job.done=false;update();
    }
  });
  window.addEventListener('pagehide',stop);
  return {control,stop,sync(c){if (key(c)!==job?.key) stop();else update();}};
}
