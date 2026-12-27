// The browser is an input/output adapter. The desk owns interpretation,
// permissions and writes, and the simulator owns the separate payment ledger.
import {randomUUID} from 'node:crypto';
import {Failure} from './tms.js';
import {languages} from './words.js';
import {choices} from './choices.js';
import {applyCheckout} from './payments.js';
import {spokenTurn,localTurn} from './assist.js';
import {spokenReply,silencePrompt} from './spoken.js';
import {dataKind,explicitStop} from '../public/call-privacy.js';
import * as n from './understand.js';

const open=new Set(['waiting','active','confirm']);
const fields={
  start:['lang','providers','revision','reminder'],turn:['text','source','confidence'],key:['digit'],
  payment:['payment','version'],language:['lang'],speech:[],end:['reason']
};
const disabled=new Set(['stopped','human','closed']);
const stop=t=>explicitStop.test(t)||n.optout.test(t)||/(?:^|\s)(?:स्टॉप|स्टाप|ஸ்டாப்)(?:[.!। ]|$)/u.test(t);
const hangup=/^(?:please )?(?:hang up|(?:end|disconnect|finish) (?:the |this )?call|goodbye|bye(?: bye)?|bas (?:itna|ho gaya)|call (?:kaat|kat|khatam) (?:do|karo)|कॉल (?:काट|खत्म|बंद) (?:दो|करो|कर दें)|அழைப்பை முடி(?:க்கவும்)?|போனை வை(?:யுங்கள்)?)(?: please| thank you)?[.!। ]*$/iu;
const repeat=/^(?:(?:can|could) you |please )?(?:say (?:that|it) again|come again|repeat(?: (?:that|it|the (?:date|time)))?|dobara (?:bolo|batao|boliye)|phir se (?:bolo|batao|boliye)|फिर से (?:बोलो|बताओ|बोलिए|बताइए)|दोबारा (?:बोलिए|बताइए)|மறுபடியும் சொல்லுங்கள்|மீண்டும் சொல்லவும்)(?: please)?[.!?। ]*$/iu;
const greeting=/^(?:hi|hello|hey|namaste|namaskar|ji boliye|हेलो|हैलो|नमस्ते|வணக்கம்|ஹலோ)[.!?। ]*$/iu;
const sensitive=(c,t)=>!!dataKind(t)||n.addressCue.test(t)||!!c.asking||c.proposal?.action==='address_update';
const sameTurn=(c,desk)=>JSON.stringify([c.messages.length,c.state,c.owner,c.operations.length,c.pay?.version,
  desk.rules(c).version,n.today(desk.now()),c.voice?.stage]);
const refused=()=>{throw new Failure(409);};
const bad=()=>{throw new Failure(400);};
const modes=['microphone','text'];
const endingContact=b=>b.action==='turn'&&stop(n.normalize(b.text))||b.action==='key'&&b.digit==='9';
function validRequest(b) {
  if (!b||typeof b.action!=='string'||!Object.hasOwn(fields,b.action)) bad();
  const permitted=['action',...fields[b.action],...(b.action==='start'?[]:['session','step'])];
  if (Object.keys(b).some(k=>!permitted.includes(k))) bad();
  if (b.action!=='start'&&(typeof b.session!=='string'||!Number.isSafeInteger(b.step))) bad();
  if (['start','language'].includes(b.action)&&!languages.includes(b.lang)) bad();
  if (b.action==='start'&&(typeof b.providers!=='boolean'||!Number.isSafeInteger(b.revision))) bad();
  if (b.action==='start'&&b.reminder!==undefined&&b.reminder!==true) bad();
  if (b.action==='key'&&(typeof b.digit!=='string'||!/^[0-9]$/.test(b.digit))) bad();
  if (b.action==='turn'&&(!modes.includes(b.source)||typeof b.text!=='string'||!b.text.trim()||
      b.text.length>(b.source==='microphone'?420:1500)||(b.confidence!==undefined&&
        (!Number.isFinite(b.confidence)||b.confidence<0||b.confidence>1)))) bad();
  if (b.action==='end'&&b.reason!==undefined&&!['hangup','silence','timeout','navigation','error'].includes(b.reason)) bad();
}

// A spoken language command changes the prompt without cancelling a pending
// proposal. Longer sentences remain normal customer turns.
export function languageRequest(t) {
  const s=t.toLowerCase().replace(/[.!?,।]/gu,' ').replace(/\s+/gu,' ').trim()
    .replace(/^(?:(?:can|could|would) (?:we|you) |let's )?(?:please |कृपया |प्लीज |தயவுசெய்து )?(?:speak |talk |switch |continue )?(?:to |in )?/u,'')
    .replace(/(?: please| में (?:बोलो|बोलिए|बोलिये|बात (?:करो|कीजिए|करें))| mein? (?:bolo|boliye|baat (?:karo|kijiye))| பேசுங்கள்| பேசு)$/u,'');
  if (/^(?:hindi|हिंदी|हिन्दी)$/u.test(s)) return 'hi';
  if (/^(?:tamil|தமிழ்|தமிழில்)$/u.test(s)) return 'ta';
  if (/^(?:english|अंग्रेजी|अंग्रेज़ी|इंग्लिश)$/u.test(s)) return 'en';
  if (/^(?:hinglish|हिंग्लिश)$/u.test(s)) return 'hinglish';
}
export function spokenWords(raw) {
  const t=n.normalize(raw);
  if (stop(t)) return 'STOP';
  // Map complete confirmation phrases only. A trailing condition, correction
  // or question mark must still go through the ordinary interpretation path.
  if (/^(?:(?:हाँ(?: जी)?|हां(?: जी)?|जी(?: हाँ| हां)?|haan(?: ?ji)?|ji haan|ha|yes)[ ,]+)?(?:कंफर्म|कन्फर्म|कनफर्म|कंफ़र्म|confirm)(?:[ ,]+(?:कर दो|करदो|कर दें|कर दीजिए|कर देना|कर दीजिये|kar do|kardo|kar dena|kar dijiye))?[.!। ]*$/iu.test(t))
    return /[\u0900-\u097f]/u.test(t)?'हाँ, कर दीजिए':'Yes, confirm';
  if (/^(?:ஆமாம்|சரி|ஆம்)?[ ,]*(?:உறுதி செய்யுங்கள்|கன்ஃபார்ம் பண்ணுங்க)[.! ]*$/u.test(t)) return 'ஆம், சரி';
  return t.replace(/मॉर्निंग/gu,'सुबह').replace(/आफ्टरनून/gu,'दोपहर').replace(/ईवनिंग|इवनिंग/gu,'शाम')
    .replace(/\b(?:parson|parsoo)\b/gi,'parso');
}

function keypad(desk,c,lang) {
  const items=choices(desk,{...c,lang});
  return items.map(({text,label},i)=>({
    digit:i===items.length-1?'0':String(i+1),text,label:label||text
  })).concat({digit:'9',text:'STOP',label:'Opt out'});
}

export class Conversations {
  constructor(desk,locales) {
    this.desk=desk;
    this.locales=locales;
    this.live=new Map(); // session state stays out of the encrypted chat journal
  }
  active(c) {
    const s=this.live.get(c.id);
    return !!s&&s.until>this.desk.now()&&open.has(c.state)&&!this.desk.stopped(c)&&
      (s.processing||s.stamp===sameTurn(c,this.desk));
  }
  allowed(c) {
    return c.synthetic===true&&c.tenant==='demo'&&!c.evalOpened&&open.has(c.state)&&
      !['menu','confirm'].includes(c.voice?.stage)&&!this.desk.stopped(c)&&!c.operations.length;
  }
  available(c) {return this.allowed(c)&&!this.active(c);}
  status(c) {
    const s=this.live.get(c.id);
    return {state:c.state,active:this.active(c),step:s?.step};
  }
  // A room that used its last action can still close its own one-time
  // session or opt out. No exit can start another call or use a provider.
  canExit(id,b) {
    const s=this.live.get(id);
    if (!s||s.id!==b?.session||s.until<=this.desk.now()) return false;
    try {validRequest(b);} catch {return false;}
    return b.action==='end'||endingContact(b);
  }
  purge(now) {
    for(const [id,s] of this.live) if(s.until<=now) this.live.delete(id);
  }
  finish(c,reason) {
    if (!this.live.delete(c.id)) return;
    if (c.voice?.stage==='answered') c.voice.stage='ended';
    this.desk.log(c,'Browser call ended'+(reason==='silence'?' · no reply':reason==='timeout'?' · time limit':''));
  }
  // Called on both sides of the asynchronous speech request. No request field
  // can specify a voice, text, phone number, model or destination.
  speechFrame(c,session,step) {
    const s=this.live.get(c.id);
    if (!s||s.processing||s.id!==session||s.step!==step||s.until<=this.desk.now()||s.stamp!==sameTurn(c,this.desk)||
        !s.prompt||!s.providers||!c.synthetic||c.evalOpened||c.tenant!=='demo'||disabled.has(c.state)||
        this.desk.stopped(c)) refused();
    return s;
  }
  async request(c,b) {
    const desk=this.desk;
    validRequest(b);
    if (c.tenant!=='demo'||c.evalOpened||!c.synthetic) throw new Failure(403);
    if (b.action==='speech') {
      const s=this.speechFrame(c,b.session,b.step);
      if (!desk.providers?.enabled||s.spoken===s.step||s.spokenCount>=12) return {state:'browser'};
      s.spoken=s.step;s.spokenCount++;
      return desk.providers.converse(desk,c,b.session,b.step,desk.preview?desk:undefined);
    }
    let response;
    await desk.serial(c.id,async row=>{response=await this.inside(row,b);});
    return response;
  }
  async inside(c,b) {
    const desk=this.desk,rule=desk.rules(c),now=desk.now();
    let s=this.live.get(c.id);
    const initial=b.action==='start',wasMismatch=!!c.analysis?.mismatch;
    let playAgain=false;
    if (initial) {
      this.purge(now);
      if (!this.available(c)||b.revision!==c.messages.length||!rule.languages.includes(b.lang)) refused();
      const offered=c.voice?.stage==='offered';
      if (offered!==!!b.reminder) refused();
      if (offered) {
        if (c.voice.mode!=='demo'||c.scenario!=='voice'||c.state!=='waiting'||c.replied||
            desk.voice.expired(c,now)||c.voice.version!==rule.version) refused();
        c.voice.stage='answered';
        desk.log(c,'Browser reminder answered · simulation');
      }
      s={id:randomUUID(),lang:b.lang,step:0,until:now+10*60000,spokenCount:0,
        providers:b.providers&&!!desk.providers&&(!desk.preview||desk.providers.preview)};
      this.live.set(c.id,s);
      c.lang=b.lang;
      desk.log(c,'Browser call started · simulated shipment');
    } else {
      if (!s||s.id!==b.session) refused();
      if (b.action==='end') {this.finish(c,b.reason);return {ended:true};}
      if (endingContact(b)) {
        if (!desk.stopped(c)) await desk.respond(c,'STOP',undefined,localTurn);
        this.finish(c);
        return {ended:true,kind:'stopped',state:'stopped',prompt:''};
      }
      if (!this.active(c)||b.step!==s.step||s.stamp!==sameTurn(c,desk)||!this.allowed(c)||
          !rule.languages.includes(s.lang)) refused();
      if (s.step>=60) {this.finish(c,'timeout');return {ended:true,kind:'timeout',prompt:''};}
      if (b.action==='payment') {
        await applyCheckout(desk,c,b.payment,b.version);
      } else {
        let t=b.action==='turn'?n.normalize(b.text):undefined;
        if (t&&dataKind(t)==='contact') throw new Failure(422);
        const mic=b.source==='microphone';
        if (mic) {
          if (s.privateText||desk.payment(c).pending) refused();
          if (b.confidence!==undefined&&b.confidence<0.55) throw new Failure(422);
          // If someone starts dictating private data, discard it. Only a
          // general intent reaches chat. Address details require typed entry.
          if (dataKind(t)==='address'||sensitive(c,t)&&!n.unsure.test(t)) t='I need to correct my address';
        }
        if (b.action==='turn'&&!s.privateText) t=spokenWords(t);
        if (b.action==='key') {
          t=s.keys.find(k=>k.digit===b.digit)?.text;
          if (!t) bad();
        }
        if (t&&hangup.test(t)) {
          this.finish(c,'hangup');
          return {ended:true,kind:'hangup',state:c.state,prompt:'',lang:s.lang};
        }
        const change=b.action==='language'?b.lang:languageRequest(t||'');
        if (change) {
          if (!rule.languages.includes(change)) throw new Failure(422);
          c.lang=s.lang=change;
          desk.log(c,'Browser call language changed');
        } else if (t&&(repeat.test(t)||greeting.test(t))) {
          playAgain=true;
          desk.log(c,'Browser call · repeated latest question');
        } else {
          if (!t) bad();
          const canAssist=s.providers&&!s.privateText&&!sensitive(c,t)&&!desk.payment(c).pending;
          s.processing=true;
          try {await desk.respond(c,t,c.messages.length,canAssist?spokenTurn:localTurn);}
          finally {s.processing=false;}
          // Hinglish dictation often returns a mixture of scripts. Preserve
          // the selected mixed voice unless the customer switches explicitly.
          const detected=n.language(t,s.lang);
          if (rule.languages.includes(detected)&&!(s.lang==='hinglish'&&['hi','en'].includes(detected))&&
              !n.affirmative(t)&&!s.privateText&&b.action!=='key'&&!sensitive(c,t)) s.lang=detected;
          if (open.has(c.state)&&rule.languages.includes(s.lang)) c.lang=s.lang;
          desk.log(c,'Browser call · '+(b.action==='key'?'keypad':mic?'speech transcribed':'text reply'));
        }
      }
    }
    const frame=spokenReply(desk,c,s,{initial:initial||playAgain||!c.replied,payment:b.payment,discrepancy:!wasMismatch&&c.analysis?.mismatch});
    const ended=!open.has(c.state)||desk.stopped(c);
    const p=desk.payment(c);
    s.step++;s.stamp=sameTurn(c,desk);s.prompt=frame.prompt;s.privateText=frame.privateText;
    s.language=this.locales[s.lang];
    s.keys=ended?[]:keypad(desk,c,s.lang);
    if (ended) s.until=Math.min(s.until,now+45000);
    const op=c.operations.find(o=>o.action!=='opt_out');
    const address=frame.privateText&&c.proposal?.action==='address_update';
    return {...frame,session:s.id,step:s.step,lang:s.lang,language:s.language,languages:desk.rules(c).languages,
      state:c.state,ended,keys:s.keys.map(({digit,label})=>({digit,label})),mismatch:!!c.analysis?.mismatch,
      canSpeak:!!(s.providers&&desk.providers?.enabled&&!disabled.has(c.state)&&s.prompt&&s.spokenCount<12),
      still:silencePrompt(s.lang,false),goodbye:silencePrompt(s.lang,true),
      privateReview:address?c.messages.at(-1).text:undefined,
      payment:!ended&&!frame.privateText&&(p.available||p.paid)?{...p,history:c.pay?.history||[]}:undefined,
      receipt:op?{phase:op.phase,action:op.action,date:op.payload.date,slot:op.payload.slot}:undefined};
  }
}
