import {CallSession} from './call-session.js';
import {inputSupport,localSpeech,inputError} from './listening.js';
import {supportsEnglish} from './offline-speech.js';
import {transcript} from './playback.js';
import {checkoutCard} from './checkout.js';

const scenarios=[
  ['Reschedule a delivery','Mango Market · Cash on delivery',{reason:'CUSTOMER_NOT_REACHABLE',brand:'Mango Market',attempt:1}],
  ['Advance payment required','Nila Home · Second failed attempt',{scenario:'repeat'}],
  ['Disputed refusal','Nila Home · Customer disagrees with the courier',{scenario:'mismatch'}],
  ['Correct an address','Mango Market · Private text for address details',{reason:'ADDRESS_ISSUE',brand:'Mango Market',attempt:1}],
  ['Switch to prepaid','Mango Market · Request a payment link',{reason:'COD_NOT_READY',brand:'Mango Market',attempt:1}],
  ['Advance payment optional','Kaveri Goods · Cash still available',{scenario:'recommend'}],
  ['Lost TMS response','Mango Market · Requires a desk check',{scenario:'recovery'}]
];
const locales={en:'en-IN',hi:'hi-IN',hinglish:'hi-IN',ta:'ta-IN'};
const names={en:'English',hi:'हिन्दी · Hindi',hinglish:'Hinglish',ta:'தமிழ் · Tamil'};
const symbols={
  mic:'M9 5a3 3 0 0 1 6 0v7a3 3 0 0 1-6 0z M5 10v2a7 7 0 0 0 14 0v-2 M12 19v3m-4 0h8',
  muted:'M3 3l18 18 M9 5a3 3 0 0 1 6 0v6M5 10v2a7 7 0 0 0 11 6m3-5v-3M12 19v3m-4 0h8',
  sound:'M3 9h4l5-5v16l-5-5H3zM15 8q4 4 0 8M18 5q7 7 0 14',
  silent:'M3 9h4l5-5v16l-5-5H3zM16 9l6 6m0-6-6 6',
  keys:'M6 5h.1M12 5h.1M18 5h.1M6 12h.1M12 12h.1M18 12h.1M6 19h.1M12 19h.1M18 19h.1',
  interrupt:'M5 8v8m4-12v16m4-14v12m4-9v6m4-4v2',
  end:'M2 14q0-6 10-6t10 6l-1 3-5-2v-3q-4-1-8 0v3l-5 2z',
  wave:'M3 10v4M7 6v12M11 3v18M15 6v12M19 9v6M23 11v2',
  replay:'M4 11a8 8 0 1 1 2 7M4 4v7h7',
  globe:'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0M3 12h18M12 3q-8 9 0 18 8-9 0-18',
  down:'M6 9l6 6 6-6',
  link:'M3 19v-2M8 19v-6M13 19V9M18 19V5',
  shield:'M12 3L4 6v6q0 6 8 10 8-4 8-10V6z M8 12l3 3 5-6',
  keyboard:'M2 5h20v14H2zM6 9h.1M10 9h.1M14 9h.1M18 9h.1M6 12h.1M10 12h.1M14 12h.1M18 12h.1M9 15h6'
};
const glyph=k=>`<svg class="vc-${k}" aria-hidden="true" viewBox="0 0 24 24"><path d="${symbols[k]}"/></svg>`;
const langOptions=(list,selected)=>list.map(k=>`<option value="${k}" ${k===selected?'selected':''}>${names[k]}</option>`).join('');
const fmtTime=sec=>[Math.floor(sec/60),sec%60].map(v=>String(v).padStart(2,'0')).join(':');
const keyButton=(id,k,name)=>`<button type="button" data-cmd="${id}" aria-label="${name}" title="${name}"><span>${glyph(k)}</span>${name}</button>`;
const samples={en:'“Could you come tomorrow evening?”',hi:'“क्या कल शाम को आ सकते हैं?”',
  hinglish:'“Kal shaam ko aa sakte ho?”',ta:'“நாளை மாலை வர முடியுமா?”'};

export function createCallRoom(root,{api,esc,icon,label,review}) {
  const el=id=>root.querySelector('#vc-'+id);
  const cmd=id=>root.querySelector('[data-cmd="'+id+'"]');
  const control=(id,text)=>{if(el(id))el(id).textContent=text;};
  const englishNote='English runs on this device. The first load is about 46 MB.';
  const fallbackNote='If unavailable or in another language, your browser may send audio to its speech service.';
  let mounted=false,caseInfo,session,c,barId,ticker,bars=[],words=[],highlight,elapsed=0,setupRevision=0,lastVolume=0.9,micConsent=false;
  let prefs={lang:'en',recipe:0,auto:true,providers:true,device:false,interrupt:false};
  const controlLine=(key,text,checked)=>`<label class="vc-check"><input type="checkbox" id="vc-${key}" ${checked?'checked':''}>${text}</label>`;
  function template() {
    return `<div class="vc-stage" data-phase="Ready">
      <div class="vc-stage-top"><span class="vc-sim">${glyph('wave')} Browser simulation</span><time id="vc-time">00:00</time></div>
      <div class="vc-agent">
        <div class="vc-orbit"><div class="vc-portrait"><img src="/mira.svg" alt="Mira wearing a support headset" width="154" height="154"><span></span></div></div>
        <div class="vc-identity"><h2>Mira <span>AI</span></h2><p>Dellivery · Delivery assistant</p></div>
        <div id="vc-wave" aria-hidden="true">${Array.from({length:41},()=>'<i></i>').join('')}</div>
        <div id="vc-status" role="status" aria-live="polite">Ready to call</div>
      </div>
      <div id="vc-tools" hidden>
        <div class="vc-buttons">${keyButton('mic','mic','Mute')}${keyButton('speaker','sound','Speaker')}${keyButton('keys','keys','Keypad')}${keyButton('interrupt','interrupt','Interrupt')}${keyButton('end','end','End call')}</div>
        <label class="vc-level">${glyph('sound')}<input aria-label="Speaker volume" id="vc-volume" min="0" max="100" value="90" type="range"><span id="vc-volumeText">90%</span></label>
      </div>
      <div class="vc-foot"><span id="vc-connection">Ready</span><span id="vc-input">Mic off</span></div>
    </div>
    <div class="vc-panel">
      <dialog id="vc-permission" aria-labelledby="vc-permission-title" aria-describedby="vc-disclosure">
        <h2 id="vc-permission-title">Enable voice replies?</h2>
        <p id="vc-disclosure"></p>
        <p>Use fictional details only. Relay doesn’t record audio. Enter any address privately by text.</p>
        <div class="actions"><button type="button" data-cmd="decline" autofocus>Keep typing</button>
          <button type="button" data-cmd="agree" class="primary">Enable mic</button></div>
      </dialog>
      <div id="vc-setup"></div>
      <div id="vc-live" hidden>
        <div class="vc-header"><div><h2>Live transcript</h2><p id="vc-ref"></p></div>
          <label class="vc-locale">${glyph('globe')}<select id="vc-lang" aria-label="Call language"></select></label></div>
        <div id="vc-info"><span id="vc-audio"></span><button type="button" data-cmd="replay">${glyph('replay')}Replay</button></div>
        <div id="vc-flag" hidden>${icon('shield')}Courier report flagged for review</div>
        <div id="vc-log" role="log" aria-label="Conversation transcript" aria-live="polite"></div>
        <div id="vc-overlays">
          <div id="vc-private" hidden></div><div id="vc-payment"></div>
          <div id="vc-keypad" hidden></div>
          <div id="vc-receipt" hidden></div>
        </div>
        <p id="vc-notice" role="status" hidden></p>
        <div id="vc-entry">
          <form id="vc-form"><input id="vc-text" type="text" aria-label="Type a reply" placeholder="Type a reply instead…" maxlength="1500" autocomplete="off" spellcheck="false" required>
            <button class="primary" aria-label="Send reply">${icon('send')}</button></form>
          <div class="vc-options"><button type="button" data-cmd="hold">${glyph('mic')}Hold to talk</button>
            <label class="vc-check"><input id="vc-auto" type="checkbox">Hands-free</label><button data-cmd="stop" type="button" title="Stop all contact about this simulated shipment">Opt out</button></div>
        </div>
        <div id="vc-summary" hidden>
          <button type="button" data-cmd="again">${glyph('replay')}New call</button>
          <button type="button" data-cmd="review" class="primary">View in desk ${icon('forward')}</button>
        </div>
      </div>
    </div>`;
  }
  function setup() {
    el('live').hidden=true;el('setup').hidden=false;el('tools').hidden=true;
    el('entry').hidden=false;el('summary').hidden=true;
    const supported=session.capabilities?.cacheOnly&&(session.capabilities.speech||session.capabilities.gemini);
    const invitation=caseInfo?.voice?.stage==='offered';
    const mode=caseInfo?`<div class="vc-case">${icon('box')}<span>${esc(caseInfo.brand)} · ${esc(caseInfo.awb)}<small>${esc(label[caseInfo.reason])}</small></span><button data-cmd="switch">Change case</button></div>`:
      `<label>Delivery scenario<select id="vc-recipe">${scenarios.map(([name],i)=>`<option value="${i}" ${prefs.recipe===i?'selected':''}>${name}</option>`).join('')}</select><small id="vc-example"></small></label>`;
    el('setup').innerHTML=`<div class="vc-kicker">${glyph('wave')} Browser simulation${session.capabilities?.cacheOnly?' · ₹0':''}</div>
      ${invitation?`<h2>Delivery reminder from Mira</h2><p>The first chat went unanswered. We skipped the wait for this simulation. Answer here or send the case to the desk.</p>`:
        `<h2>Start a conversation</h2><p>Play the customer. Change a delivery, ask a question or correct a time before confirming.</p>`}
      <div class="vc-fields">${mode}<label>Language<select id="vc-language" aria-label="Conversation language"></select></label>
        <label>Microphone mode<select id="vc-mode"><option value="auto">Hands-free</option><option value="hold">Push to talk</option></select></label></div>
      <div class="vc-consent">${glyph('shield')}<div><b>Use fictional details only</b>
        <p id="vc-routing"></p><p>Relay doesn’t record audio. Replies appear in this private test case. Type addresses privately. Never share a real PIN or phone number.</p></div></div>
      <details class="vc-advanced"><summary>Audio &amp; privacy options</summary>
        ${controlLine('device','Only use on-device recognition',prefs.device)}
        <div class="vc-prepare" hidden><button data-cmd="prepare" type="button">Check English input</button>
          <span id="vc-test" role="status">Test with silence. Your mic stays off.</span></div>
        ${controlLine('interrupt','Interrupt by speaking over Mira · headphones recommended',prefs.interrupt)}
        ${supported?controlLine('providers','Reuse cached suggestions and voice clips when available',prefs.providers):''}
        <p>Recognition pauses while Mira speaks. With interruption enabled, a local volume detector can cut playback short. Wait for Listening to give your reply.</p>
      </details>
      <div id="vc-provider"></div>
      <div class="vc-start"><button class="primary" data-cmd="start">${glyph('mic')}${invitation?'Answer with mic':'Talk to AI Agent'}</button><button data-cmd="type">${glyph('keyboard')}Use text instead</button></div>
      ${invitation?`<div class="vc-options"><button data-cmd="miss">No answer · Send to desk</button><button data-cmd="optout">Opt out</button></div>`:''}
      <p id="vc-help" role="status"></p>`;
    el('mode').value=prefs.auto?'auto':'hold';
    root.querySelector('.vc-stage').dataset.phase=invitation?'Reminder':'Ready';
    control('status',invitation?'Browser reminder':'Ready to call');control('input','Mic off');control('time','00:00');
    control('connection','Connected');draw(0,true);setupChoice();
  }
  function setupChoice() {
    const index=Number(el('recipe')?.value||0),[,hint,recipe]=scenarios[index];
    const brand=caseInfo?.brand||recipe.brand||session.scenarios?.find(s=>s.id===recipe.scenario)?.brand;
    const allowed=session.brands[brand]?.languages||Object.keys(locales);
    const active=el('language').value||caseInfo?.lang||prefs.lang;
    el('language').innerHTML=langOptions(allowed,allowed.includes(active)?active:allowed[0]);
    control('example',hint);
    route();
  }
  async function route() {
    const revision=++setupRevision,lang=el('language').value;
    const issue=inputSupport(window,locales[lang]);
    const english=supportsEnglish(window,locales[lang]);
    const privateStart=caseInfo?caseInfo.privateText:
      scenarios[Number(el('recipe')?.value)][2].reason==='ADDRESS_ISSUE';
    const reuse=el('providers')?.checked;
    const capabilities=session.capabilities||{};
    const sources=[capabilities.gemini?'Gemini':'',capabilities.speech?'ElevenLabs':''].filter(Boolean).join(' and ');
    control('provider','No phone call. '+(reuse?`${sources} cache only. `:'')+
      'Local interpretation. Browser voice may use an online service.');
    if (reuse&&capabilities.speech) {
      const credit=document.createElement('a');
      credit.href='https://elevenlabs.io';credit.rel='noreferrer';credit.target='_blank';
      credit.textContent='elevenlabs.io';
      el('provider').append(' ',credit);
    }
    const device=el('device').checked;
    cmd('prepare').parentElement.hidden=!!issue||!english||privateStart;
    const warning='Your browser may send microphone audio to its speech service for transcription. Start only if you agree.';
    control('routing',privateStart?'The microphone stays off for address details. Confirm the change on screen.':issue||warning);
    cmd('start').disabled=!!issue||privateStart||device;
    cmd('type').classList.toggle('primary',cmd('start').disabled);
    control('help',issue?'For microphone input, try a current Chrome window on this computer.':privateStart?'Use text to start securely.':'Try saying '+samples[lang]);
    if (issue||privateStart) return;
    if (english) {
      control('routing',englishNote+(device?' Only on-device recognition is allowed.':' '+fallbackNote));
      cmd('start').disabled=false;cmd('type').classList.remove('primary');
      return;
    }
    const local=await localSpeech(window,locales[lang]);
    if (!mounted||revision!==setupRevision||c.active) return;
    control('routing',local?'An installed language pack can transcribe speech on this device. Other languages may use browser servers unless on-device only is selected.':
      device?inputError('local'):warning);
    cmd('start').disabled=device&&!local;
    cmd('type').classList.toggle('primary',cmd('start').disabled);
  }
  function draw(t,idle=false) {
    const speaking=c.phase==='Speaking',listening=c.phase==='Listening';
    const energy=idle?0:speaking?c.speaker.level():listening?c.mic.level():0;
    const quiet=c.phase==='Thinking';
    if (!idle&&!speaking&&!listening&&!quiet&&c.phase!=='Connecting') {
      if (bars[0]?.style.height!=='4px') bars.forEach(b=>b.style.height='4px');
      return;
    }
    const reduce=window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduce&&!idle) return;
    bars.forEach((b,i)=>{
      const envelope=1-Math.abs(i-20)/22,signal=0.28+Math.abs(Math.sin(i*1.37+t/184)*Math.cos(i*0.33-t/320));
      const height=idle?4+envelope*17*signal:4+envelope*(quiet?11:Math.min(47,energy*280))*signal;
      b.style.height=Math.min(52,height)+'px';
    });
  }
  function runUI() {
    const clock=()=>{
      if (!mounted||!c.active) return;
      c.tick();
      if (!c.active) return;
      const seconds=Math.floor((Date.now()-c.startedAt)/1000);
      if (elapsed!==seconds) {elapsed=seconds;control('time',fmtTime(elapsed));}
    };
    clearInterval(ticker);ticker=setInterval(clock,120);
    let prev=0;
    const live=t=>{
      if (!mounted||!c.active) return;
      if (t-prev>38) {draw(t);prev=t;}
      barId=requestAnimationFrame(live);
    };
    cancelAnimationFrame(barId);barId=requestAnimationFrame(live);
  }
  function message(sender,content) {
    const log=el('log'),node=document.createElement('div');
    node.className='vc-line '+sender;
    node.innerHTML=`<div><b>${sender.startsWith('me')?'You':'Mira'}</b> <time>${fmtTime(elapsed)}</time></div>${content}`;
    log.append(node);log.scrollTop=log.scrollHeight;return node;
  }
  function clearHighlight() {highlight?.classList.remove('speaking');highlight=null;}
  function speakLine(frame) {
    clearHighlight();
    if (!frame.prompt) return;
    const line=message('mira',transcript(frame,esc));
    words=Array.from(line.querySelectorAll('[data-point]'));
  }
  function renderFrame(frame) {
    speakLine(frame);
    el('lang').innerHTML=langOptions(frame.languages||[prefs.lang],frame.lang||prefs.lang);
    if (c.case) control('ref',c.case.brand+' · '+c.case.awb);
    el('flag').hidden=!frame.mismatch;
    const secure=el('private');
    secure.hidden=!frame.privateText;
    secure.innerHTML=frame.privateText?`<b>${glyph('shield')} Private text · Mic off</b><p>${esc(frame.privateReview||'Use the message box for fictional address details. These fields stay out of speech and model requests.')}</p>`:'';
    const pay=el('payment');
    pay.innerHTML=checkoutCard(frame.payment,frame.lang);
    el('overlays').scrollTop=0;
    const pad=el('keypad');
    pad.innerHTML=(frame.keys||[]).map(k=>`<button data-key="${esc(k.digit)}"><b>${esc(k.digit)}</b>${esc(k.label)}</button>`).join('');
    pad.hidden=!(frame.privateReview&&frame.keys?.length);
    cmd('keys').setAttribute('aria-pressed',String(!pad.hidden));
    el('text').placeholder=frame.privateText?'Type fictional details privately…':'Type a reply instead…';
    const receipt=frame.receipt;
    if (receipt) {
      const ok=receipt.phase==='verified';
      el('receipt').className=ok?'success':'';
      el('receipt').hidden=false;
      el('receipt').innerHTML=`${icon(ok?'check':'clock')}<span><b>${ok?'Verified in simulated TMS':'Verification needed'}</b><small>${esc([label[receipt.action],receipt.date,receipt.slot].filter(Boolean).join(' · '))}</small></span>`;
    }
    el('log').scrollTop=el('log').scrollHeight;
  }
  function state() {
    if (!mounted||!el('live')) return;
    const active=c.active,f=c.frame,mic=c.mic.ready;
    const issue=inputSupport(window,f?.language||locales[prefs.lang]);
    const isPending=c.requesting;
    const status=active?c.phase:c.reason==='verified'?'Verified · Call ended':c.reason==='stopped'?'Opted out':'Call ended';
    root.querySelector('.vc-stage').dataset.phase=c.phase;
    control('status',status);
    control('connection',c.offline?'Reconnecting':active?'Connected':'Disconnected');
    control('input',c.input||'Mic off');
    control('audio',c.audio||'Browser voice');
    el('tools').hidden=el('entry').hidden=!active;el('summary').hidden=active;
    cmd('review').disabled=!c.id;
    el('lang').disabled=!active||c.busy||c.closing||!!f?.ended||isPending;
    cmd('replay').disabled=!f||c.busy||c.closing||!c.volume||!f.prompt||!active;
    cmd('replay').hidden=!active;
    cmd('keys').disabled=c.busy||c.closing||!f?.keys?.length;
    cmd('interrupt').disabled=!c.playing;
    cmd('hold').disabled=c.blocked()||!mic||c.loading||c.editing||c.busy;
    cmd('hold').classList.toggle('vc-held',!!c.held);
    cmd('hold').setAttribute('aria-pressed',String(!!c.held));
    cmd('mic').disabled=(!!issue&&!mic||c.blocked())&&!isPending;
    cmd('mic').innerHTML=`<span>${glyph(mic?'mic':'muted')}</span>${isPending?'Skip mic':mic?'Mute':'Enable mic'}`;
    cmd('mic').setAttribute('aria-label',isPending?'Skip microphone':mic?'Mute microphone':'Enable microphone');
    cmd('mic').title=issue||(mic?'Mute microphone':'Enable microphone');
    cmd('mic').classList.toggle('off',!mic);
    cmd('speaker').innerHTML=`<span>${glyph(c.volume?'sound':'silent')}</span>${c.volume?'Speaker':'Sound off'}`;
    cmd('speaker').classList.toggle('off',!c.volume);
    cmd('speaker').setAttribute('aria-pressed',String(!!c.volume));
    el('volume').value=Math.round(c.volume*100);control('volumeText',el('volume').value+'%');
    el('auto').checked=c.auto;el('auto').disabled=!!issue||c.blocked();
    el('text').disabled=!active||c.busy||c.closing||!!f?.ended;
    el('form').querySelector('button').disabled=el('text').disabled;
    for(const b of root.querySelectorAll('[data-key],[data-pay]')) b.disabled=!active||c.busy||c.closing;
    cmd('stop').disabled=!f||!!f.ended||c.phase==='Opting out';
    const notice=[c.micNotice,c.notice].filter(Boolean).join(' ');
    el('notice').hidden=!notice;control('notice',notice);
    if (!active) {
      clearInterval(ticker);cancelAnimationFrame(barId);draw(0,true);
      if (el('permission').open) el('permission').close();
      el('payment').replaceChildren();el('private').hidden=el('keypad').hidden=true;
      control('audio',c.reason==='review'?'Desk review requested':'Conversation finished');
    }
  }
  function notify(type,value) {
    if (!mounted) return;
    switch(type) {
      case 'reset':
        elapsed=0;words=[];highlight=null;
        el('setup').hidden=true;el('live').hidden=false;el('text').value='';
        el('payment').replaceChildren();el('log').replaceChildren();
        el('private').hidden=el('flag').hidden=el('keypad').hidden=el('receipt').hidden=true;
        el('lang').innerHTML=langOptions(Object.keys(locales),prefs.lang);
        control('ref','Creating a private test case…');runUI();
        if (window.matchMedia('(max-width: 950px)').matches) root.scrollIntoView({block:'start'});
        break;
      case 'state': state();break;
      case 'frame': renderFrame(value);break;
      case 'hint': speakLine(value);break;
      case 'word': {
        clearHighlight();
        if (!value) break;
        for(const w of words) if(Number(value.points?w.dataset.point:w.dataset.offset)<=value.offset) highlight=w;
        highlight?.classList.add('speaking');break;
      }
      case 'customer':message('me',`<p>${esc(value.privateText?'Private reply sent':value.text)}</p>`);break;
      case 'partial': {
        const partial=el('partial');
        if (!value) partial?.remove();
        else {
          if (!partial) message('me vc-dictation','<p id="vc-dictation"></p>').id='vc-partial';
          control('dictation',value);el('log').scrollTop=el('log').scrollHeight;
        }
        break;
      }
      case 'draft':el('text').value=value;break;
    }
  }
  function begin(microphone) {
    if (c.active) return;
    if (!microphone||!supportsEnglish(window,locales[el('language').value])||c.mic.english.job)
      c.mic.english.close();
    micConsent=microphone;
    ++setupRevision;
    prefs={lang:el('language').value,recipe:Number(el('recipe')?.value||0),auto:el('mode').value==='auto',
      providers:!!el('providers')?.checked,device:el('device').checked,interrupt:el('interrupt').checked};
    c.start({caseId:caseInfo?.id,recipe:scenarios[prefs.recipe][2],lang:prefs.lang,providers:prefs.providers,
      reminder:caseInfo?.voice?.stage==='offered',
      microphone,onDevice:prefs.device,auto:prefs.auto,interruptible:prefs.interrupt});
  }
  async function dismiss(optout) {
    if (c.active||caseInfo?.voice?.stage!=='offered') return;
    const id=caseInfo.id,rev=++setupRevision;
    for (const button of el('setup').querySelectorAll('button,select,input')) button.disabled=true;
    control('help',optout?'Saving opt-out…':'Sending case to the desk…');
    try {
      await api('cases/'+id,optout?{command:'simulate',text:'STOP'}:{command:'voice-miss'});
      if (mounted&&rev===setupRevision) review(id);
    } catch (err) {
      if (!mounted||rev!==setupRevision) return;
      if (err.status===409) return review(id);
      setup();control('help','Could not verify the change. Open the case to check its timeline.');
    }
  }
  root.addEventListener('input',e=>{
    if (e.target===el('text')) c.edit(!!e.target.value.trim());
    if (e.target===el('volume')) {
      const v=Number(e.target.value)/100;
      if (v) lastVolume=v;
      c.setVolume(v);
    }
  });
  root.addEventListener('change',e=>{
    if (e.target===el('recipe')) setupChoice();
    if (['language','providers','device'].some(k=>e.target===el(k))) route();
    if (e.target===el('lang')) c.send({action:'language',lang:e.target.value});
    if (e.target===el('auto')) c.setAuto(e.target.checked);
  });
  root.addEventListener('click',e=>{
    const btn=e.target.closest('button');
    if (!btn||btn.disabled) return;
    const d=btn.dataset;
    if (d.pay) return c.send({action:'payment',payment:d.pay,version:d.version});
    if (d.key) return c.send({action:'key',digit:d.key});
    switch(d.cmd) {
      case 'prepare': {
        const room=c,engine=c.mic.english;
        btn.disabled=true;control('test','Loading English and checking audio…');
        engine.check(c.speaker.prime()).then(ok=>{
          if (!mounted||room!==c||c.active||btn!==cmd('prepare')) return;
          btn.disabled=false;
          control('test',ok?'English ready on this device. Mic stayed off.':'Could not load English. Retry or use text.');
          if (!ok) engine.close();
        });
        return;
      }
      case 'start':return begin(true);
      case 'type':return begin(false);
      case 'miss':return dismiss(false);
      case 'optout':return dismiss(true);
      case 'mic':
        if (c.mic.ready||c.requesting) return c.mute();
        if (micConsent) return c.enableMic();
        control('disclosure',c.onDevice?'Only on-device recognition will be used. If it is unavailable, continue by text.':
          supportsEnglish(window,c.frame?.language)?englishNote+' '+fallbackNote:
          'Your browser may send microphone audio to its speech service for transcription. Enable the microphone only if you agree.');
        return el('permission').showModal();
      case 'decline':return el('permission').close();
      case 'agree':
        el('permission').close();micConsent=true;
        return c.enableMic();
      case 'speaker':c.speaker.prime();return c.setVolume(c.volume?0:lastVolume);
      case 'keys': {
        const pad=el('keypad');pad.hidden=!pad.hidden;
        btn.setAttribute('aria-pressed',String(!pad.hidden));
        if (!pad.hidden) el('overlays').scrollTop=el('overlays').scrollHeight;
        el('log').scrollTop=el('log').scrollHeight;
        return;
      }
      case 'interrupt':return c.interrupt();
      case 'end':return c.end();
      case 'replay':c.speaker.prime();return c.play();
      case 'stop':return c.send({action:'key',digit:'9'});
      case 'again':case 'switch':caseInfo=null;prefs.lang='en';return setup();
      case 'review':return review(c.id);
    }
  });
  root.addEventListener('submit',e=>{
    e.preventDefault();
    const text=el('text').value.trim();
    if (text) c.send({action:'turn',text,source:'text'});
  });
  root.addEventListener('pointerdown',e=>{
    const target=e.target.closest('[data-cmd="hold"]');
    if (!target||target.disabled||e.button!==0) return;
    e.preventDefault();target.setPointerCapture(e.pointerId);c.push();
  });
  for(const ev of ['pointerup','pointercancel','lostpointercapture']) root.addEventListener(ev,()=>c?.release());
  root.addEventListener('keydown',e=>{
    if (e.target===cmd('hold')&&[' ','Enter'].includes(e.key)) {e.preventDefault();if (!e.repeat) c.push();}
    if (!el('keypad')?.hidden&&e.target!==el('text')&&/^[0-9]$/.test(e.key)&&!e.repeat) {
      const target=root.querySelector('[data-key="'+e.key+'"]');
      if (target) {e.preventDefault();target.click();}
    }
  });
  root.addEventListener('keyup',e=>{if(e.target===cmd('hold')) c.release();});
  function disconnect() {
    if (c?.active) c.end('navigation');
    else if (c) {c.mic.close();c.speaker.close();}
  }
  window.addEventListener('pagehide',disconnect);
  document.addEventListener('visibilitychange',()=>{
    if (document.hidden&&c?.active) {
      c.mute();if(c.playing)c.interrupt();
      if (c.active) {c.notice='The microphone was turned off when you left this tab.';c.update();}
    }
  });
  return {
    get active() {return mounted&&c?.active;},
    show(desk,selected) {
      session=desk;
      if (mounted) return;
      if (!desk.demo) {root.innerHTML='<div class="empty">Calls are available in the synthetic simulation only.</div>';return;}
      mounted=true;caseInfo=selected;
      root.innerHTML=template();c=new CallSession({api,notify});
      bars=[...el('wave').children];setup();
    },
    leave() {
      if (!mounted) return;
      disconnect();mounted=false;++setupRevision;
      clearInterval(ticker);cancelAnimationFrame(barId);root.replaceChildren();bars=[];words=[];
    }
  };
}
