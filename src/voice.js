import {randomUUID} from 'node:crypto';
import {dates,today} from './understand.js';
import {say} from './words.js';
import {Failure} from './tms.js';
import {Conversations} from './calls.js';

const active=v=>v && ['menu','confirm'].includes(v.stage);
const slots=['morning','afternoon','evening'];
export const locales={en:'en-IN',hinglish:'hi-IN',hi:'hi-IN',ta:'ta-IN'};
const text={
  locked:['Please finish the payment step in chat before booking another delivery.',
    'अगली डिलीवरी का समय चुनने से पहले चैट में भुगतान पूरा करें।',
    'அடுத்த டெலிவரி நேரத்தைத் தேர்வு செய்யும் முன் அரட்டையில் பணம் செலுத்தவும்.'],
  hello:['This is a delivery reminder from Dellivery.','डेलिवरी की ओर से आपके पार्सल के लिए यह एक रिमाइंडर है।','இது டெல்லிவரி நிறுவனத்தின் பார்சல் நினைவூட்டல்.'],
  slots:['For delivery on {day}, press 1 for morning, 2 for afternoon or 3 for evening.',
    '{day} को डिलीवरी के लिए सुबह के लिए एक, दोपहर के लिए दो, या शाम के लिए तीन दबाएँ।',
    '{day} அன்று டெலிவரிக்கு, காலைக்கு ஒன்று, மதியத்திற்கு இரண்டு, மாலைக்கு மூன்று அழுத்தவும்.'],
  back:['To return the parcel press 4.','पार्सल वापस करने के लिए चार दबाएँ।','பார்சலைத் திருப்பி அனுப்ப நான்கு அழுத்தவும்.'],
  choice:['To confirm press 1. To change press 2.','पुष्टि के लिए एक दबाएँ। बदलने के लिए दो दबाएँ।','உறுதிப்படுத்த ஒன்று, மாற்ற இரண்டு அழுத்தவும்.'],
  help:['For a person press 0. To stop all contact press 9.',
    'सहायता के लिए शून्य, सभी संदेश और कॉल बंद करने के लिए नौ दबाएँ।',
    'உதவிக்கு பூஜ்ஜியம், செய்திகள் மற்றும் அழைப்புகளை நிறுத்த ஒன்பது அழுத்தவும்.'],
  queued:['We received your request. Please check the chat for verification. Goodbye.',
    'आपका अनुरोध मिला। पुष्टि के लिए चैट देखें। धन्यवाद।',
    'உங்கள் கோரிக்கை கிடைத்தது. உறுதிப்படுத்தலை அரட்டையில் பார்க்கவும். நன்றி.'],
  desk:['Our support team will review this. Goodbye.','हमारी टीम इसकी जाँच करेगी। धन्यवाद।','எங்கள் குழு இதைப் பரிசீலிக்கும். நன்றி.'],
  stop:['All contact has been stopped. Goodbye.','सभी संदेश और कॉल बंद कर दिए गए हैं। धन्यवाद।','செய்திகளும் அழைப்புகளும் நிறுத்தப்பட்டன. நன்றி.']
};
const mixed={
  hello:'नमस्ते, ये Dellivery से आपके parcel का reminder है।',
  slots:'{day} को delivery के लिए morning का एक, afternoon का दो, या evening का तीन दबाएँ।',
  locked:'अगली delivery से पहले chat में payment पूरा करें।',
  back:'Parcel return करने के लिए चार दबाएँ।',
  choice:'Confirm करने के लिए एक, change करने के लिए दो दबाएँ।',
  help:'Support के लिए शून्य, सभी calls और messages रोकने के लिए नौ दबाएँ।'
};
function prompt(c) {
  const v=c.voice,lang=v.lang;
  const part=k=>lang==='hinglish'&&mixed[k]?mixed[k]:text[k][lang==='ta'?2:lang==='en'?0:1];
  if (!active(v)) return text[v.stage]?part(v.stage):'';
  const day=new Intl.DateTimeFormat(locales[lang],{weekday:'long',day:'numeric',month:'long',timeZone:'Asia/Kolkata'}).format(new Date(v.date));
  if (v.stage==='confirm') {
    const voice={lang:lang==='hinglish'?'hi':lang};
    const slot=v.choice.payload.slot;
    return [say(voice,v.choice.action,{date:day,slot:slot?say(voice,slot):''}),part('choice'),part('help')].join(' ');
  }
  return [part('hello'),v.locked?part('locked'):v.retry?part('slots').replace('{day}',day):'',
    v.returns?part('back'):'',part('help')].filter(Boolean).join(' ');
}

// Only public, non-identifying fields. No phone, credentials or callback tokens.
export function voiceView(c) {
  const v=c.voice;
  if (!v) return;
  const {mode,stage,step,retry,returns,locked}=v;
  return {mode,stage,step,retry,returns,locked,active:!!active(v),language:locales[v.lang],prompt:prompt(c)};
}

const e164=/^\+[1-9][0-9]{7,14}$/;
const id=/^CA[a-fA-F0-9]{32}$/;
export async function configuredCalls(env,tenant,client) {
  if (env.VOICE_ENABLED!=='true') return null;
  const {TWILIO_ACCOUNT_SID:account,TWILIO_AUTH_TOKEN:token,TWILIO_FROM:from,PUBLIC_ORIGIN:origin}=env;
  if (tenant==='demo'||!tenant||!/^AC[a-fA-F0-9]{32}$/.test(account)||!token||
      !e164.test(from)||!/^https:\/\/[a-z0-9.-]+(?::\d+)?$/i.test(origin))
    throw new Error('Voice needs an authenticated tenant, Twilio credentials and an HTTPS origin.');
  let allow;
  try {allow=JSON.parse(env.VOICE_CONSENTS);}
  catch {throw new Error('VOICE_CONSENTS must be an object.');}
  if (!allow||typeof allow!=='object'||Array.isArray(allow)||!Object.keys(allow).length)
    throw new Error('Voice requires a consent allowlist.');
  for (const entry of Object.values(allow)) {
    if (!entry || !e164.test(entry.to) || entry.to===from || !Number.isFinite(Date.parse(entry.validUntil)) ||
        typeof entry.consentId!=='string'||!entry.consentId.trim())
      throw new Error('Voice consent must include a valid destination, expiry and consent ID.');
  }
  // This build never creates a network client. The legacy DTMF adapter is
  // exercised only with an explicit in-process test double.
  if (!client) return null;
  const {default:twilio}=await import('twilio');
  const sdk=client;
  const base=c=>origin+'/api/voice/'+c.id+'/'+c.voice.nonce;
  return {
    tenant,
    eligible(c,now) {
      // A test destination is explicitly provisioned, never taken from a TMS record.
      // 09:00–19:00 IST is a conservative pilot window, not a regulatory assertion.
      const hour=new Date(now+19800000).getUTCHours();
      return c.tenant===tenant && !c.evalOpened && hour>=9 && hour<19 &&
        Object.hasOwn(allow,c.awb) && Date.parse(allow[c.awb].validUntil)>now;
    },
    async dial(c) {
      const call=await sdk.calls.create({from,to:allow[c.awb].to,url:base(c)+'/menu',method:'POST',
        statusCallback:base(c)+'/status',statusCallbackEvent:['completed'],statusCallbackMethod:'POST',
        timeout:20,timeLimit:120,record:false});
      if (!id.test(call.sid)) throw new Failure(502);
      return call.sid;
    },
    async hangup(sid) {if (id.test(sid)) await sdk.calls(sid).update({status:'completed'});},
    authenticate(url,signature,params) {
      if (!signature || !id.test(params.CallSid) || params.AccountSid!==account ||
          !twilio.validateRequest(token,signature,origin+url,params)) throw new Failure(403);
    },
    xml(c,quiet=false) {
      const out=new twilio.twiml.VoiceResponse();
      const v=voiceView(c);
      if (!quiet && v.prompt) {
        const target=v.active?out.gather({numDigits:1,input:'dtmf',timeout:8,actionOnEmptyResult:true,
          method:'POST',action:base(c)+'/key-'+v.step}):out;
        target.say({language:v.language,voice:'Google.'+v.language+'-Standard-A'},v.prompt);
      }
      out.hangup();
      return out.toString();
    }
  };
}

export class VoiceReminders {
  constructor(desk) {this.desk=desk;this.provider=null;this.calls=new Conversations(desk,locales);}
  async begin(c,mode,invite=false) {
    const desk=this.desk,now=desk.now(),rules=desk.rules(c);
    if (c.state!=='waiting'||c.replied||c.reminded||c.voice||this.calls.active(c)||desk.stopped(c)||
        !rules.languages.includes(c.lang)) return false;
    if (mode==='live'?!this.provider?.eligible(c,now):c.tenant!=='demo') return false;
    if (invite) {
      // A judge explicitly skips the wait for one synthetic, unanswered chat.
      // Share the normal reminder marker so a later timer cannot send again.
      if (mode!=='demo'||!c.synthetic||c.evalOpened||c.scenario!=='voice'||!this.calls.available(c)) return false;
      c.reminded=now;
      c.voice={mode,started:now,lang:c.lang,stage:'offered',version:rules.version};
      desk.log(c,'Simulated no reply · reminder wait skipped');
      desk.log(c,'Browser reminder offered · no phone call');
      return true;
    }
    const date=dates(now).find(d=>d>today(now));
    const locked=desk.payment(c).locked;
    c.reminded=now;
    c.voice={mode,started:now,date,lang:c.lang,nonce:randomUUID(),step:1,stage:'menu',
      locked,retry:!locked&&c.reason!=='ADDRESS_ISSUE' && rules.actions.includes('reattempt'),returns:rules.actions.includes('rto')};
    desk.log(c,mode==='demo'?'Voice reminder · simulator':'Voice reminder · approved destination');
    // Persist the single attempt before the provider call. A lost response must never trigger a redial.
    desk.persist(c);await desk.store.flush();
    if (mode==='live') {
      try {
        c.voice.sid=await this.provider.dial(c);
        desk.log(c,'Voice reminder accepted');
      } catch {this.review(c,'Voice call not confirmed');}
    }
    return true;
  }
  review(c,reason) {
    c.voice.stage='desk';delete c.voice.choice;
    this.desk.handoff(c,reason,null);
  }
  end(c) {
    if (c.voice?.stage==='offered') {
      c.voice.stage='ended';
      this.desk.log(c,'Browser reminder withdrawn');
      return;
    }
    if (!active(c.voice)) return;
    const v=c.voice;
    v.stage='ended';delete v.choice;
    this.desk.log(c,'Voice reminder ended');
    if (v.mode==='live' && v.sid && this.provider)
      this.provider.hangup(v.sid).catch(()=>{}); // Any subsequent webhook also hangs up.
  }
  miss(c) {
    if (c.voice?.stage!=='offered'||c.voice.mode!=='demo'||!c.synthetic||c.evalOpened||
        c.state!=='waiting'||c.replied||this.desk.stopped(c)) throw new Failure(409);
    c.voice.stage='missed';c.outcome='no_reply';
    this.desk.handoff(c,'No answer to simulated browser reminder',null);
  }
  async press(c,digit,step) {
    const v=c.voice,desk=this.desk;
    if (!v || desk.stopped(c)) return;
    // STOP is honored even on a delayed, signed callback after desk takeover.
    if (digit==='9') {
      v.stage='stop';delete v.choice;c.replied=true;
      desk.log(c,'Voice opt-out requested');
      await desk.optOut(c,false,v.mode==='live');
      return;
    }
    if (!active(v)||v.step!==step||c.state!=='waiting') return;
    if (!digit) return this.review(c,'No voice input');
    c.replied=true;
    if (!desk.rules(c).languages.includes(c.lang)) return this.review(c,'Language requires specialist');
    if (digit==='0') return this.review(c,v.mode==='demo'?'Requested a person in simulation':'Requested a person by phone');
    if (v.stage==='confirm' && digit==='1') {
      const change=v.choice;
      if (!desk.rules(c).actions.includes(change.action) ||
          (change.action==='reattempt' && (desk.payment(c).locked||!dates(desk.now()).includes(v.date))))
        return this.review(c,'Voice offer expired or restricted');
      v.stage='queued';delete v.choice;
      desk.log(c,(v.mode==='demo'?'Simulated keypad confirmation':'Customer confirmed by phone')+' · '+change.action);
      return desk.commit(c,change,v.mode==='live');
    }
    if (++v.step>6) return this.review(c,'Voice input limit reached');
    if (v.stage==='confirm' && digit==='2') {
      v.stage='menu';delete v.choice;desk.log(c,'Voice selection withdrawn');return;
    }
    if (v.stage!=='menu') return this.review(c,'Unknown voice selection');
    if (/^[123]$/.test(digit) && v.retry&&!desk.payment(c).locked)
      v.choice={action:'reattempt',payload:{date:v.date,slot:slots[Number(digit)-1],
        note:v.mode==='demo'?'Simulated keypad confirmation':'Customer confirmed by phone'}};
    else if (digit==='4' && v.returns)
      v.choice={action:'rto',payload:{reason:'customer_refused'}};
    else return this.review(c,'Unknown voice selection');
    v.stage='confirm';
    desk.log(c,'Voice confirmation requested · '+v.choice.action);
  }
  async simulate(id,command,digit,step) {
    const desk=this.desk;
    return desk.serial(id,async c=>{
      if (c.tenant!=='demo') throw new Failure(403);
      if (command==='voice-demo'||command==='voice-invite') {
        if (!await this.begin(c,'demo',command==='voice-invite')) throw new Failure(409);
      } else if (command==='voice-miss') {
        this.miss(c);
      } else {
        if (!active(c.voice)||c.voice.mode!=='demo'||!Number.isSafeInteger(step)||!/^[0-49]$/.test(digit))
          throw new Failure(409);
        await this.press(c,digit,step);
      }
    });
  }
  async callback(url,match,signature,params) {
    const desk=this.desk,p=this.provider;
    if (!p) throw new Failure(404);
    p.authenticate(url,signature,params);
    const [,caseId,nonce,action]=match;
    let xml;
    await desk.serial(caseId,async c=>{
      const v=c.voice;
      if (c.tenant!==p.tenant||v?.mode!=='live'||v.nonce!==nonce||v.sid!==params.CallSid) throw new Failure(403);
      if (action==='status') {
        if (active(v) && ['completed','no-answer','busy','canceled','failed'].includes(params.CallStatus))
          this.review(c,'Voice ended without confirmation');
        xml=p.xml(c,true);return;
      }
      if (desk.stopped(c)) {xml=p.xml(c,true);return;}
      if (action.startsWith('key-')) await this.press(c,params.Digits||'',Number(action.slice(4)));
      xml=p.xml(c);
    });
    return xml;
  }
  expired(c,now) {return (active(c.voice)||c.voice?.stage==='offered') && now-c.voice.started>=180000;}
}
