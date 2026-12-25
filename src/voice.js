import {randomUUID} from 'node:crypto';
import {dates,today} from './understand.js';
import {say} from './words.js';
import {Failure} from './tms.js';

const active=v=>v && ['menu','confirm'].includes(v.stage);
const slots=['morning','afternoon','evening'];
const locales={en:'en-IN',hinglish:'hi-IN',hi:'hi-IN',ta:'ta-IN'};
const text={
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
function prompt(c) {
  const v=c.voice,lang=v.lang;
  const part=k=>text[k][lang==='ta'?2:lang==='en'?0:1];
  if (!active(v)) return text[v.stage]?part(v.stage):'';
  const day=new Intl.DateTimeFormat(locales[lang],{weekday:'long',day:'numeric',month:'long',timeZone:'Asia/Kolkata'}).format(new Date(v.date));
  if (v.stage==='confirm') {
    const voice={lang:lang==='hinglish'?'hi':lang};
    const slot=v.choice.payload.slot;
    return [say(voice,v.choice.action,{date:day,slot:slot?say(voice,slot):''}),part('choice'),part('help')].join(' ');
  }
  return [part('hello'),v.retry?part('slots').replace('{day}',day):'',v.returns?part('back'):'',part('help')].filter(Boolean).join(' ');
}

// Only public, non-identifying fields. No phone, credentials or callback tokens.
export function voiceView(c) {
  const v=c.voice;
  if (!v) return;
  const {mode,stage,step,retry,returns}=v;
  return {mode,stage,step,retry,returns,active:!!active(v),language:locales[v.lang],prompt:prompt(c)};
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
  const {default:twilio}=await import('twilio');
  const sdk=client||twilio(account,token,{timeout:5000,autoRetry:false});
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
  constructor(desk) {this.desk=desk;this.provider=null;}
  async begin(c,mode) {
    const desk=this.desk,now=desk.now(),rules=desk.rules(c);
    if (c.state!=='waiting'||c.replied||c.reminded||c.voice||desk.stopped(c)||
        !rules.languages.includes(c.lang)) return false;
    if (mode==='live'?!this.provider?.eligible(c,now):c.tenant!=='demo') return false;
    const date=dates(now).find(d=>d>today(now));
    c.reminded=now;
    c.voice={mode,started:now,date,lang:c.lang,nonce:randomUUID(),step:1,stage:'menu',
      retry:c.reason!=='ADDRESS_ISSUE' && rules.actions.includes('reattempt'),returns:rules.actions.includes('rto')};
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
    if (!active(c.voice)) return;
    const v=c.voice;
    v.stage='ended';delete v.choice;
    this.desk.log(c,'Voice reminder ended');
    if (v.mode==='live' && v.sid && this.provider)
      this.provider.hangup(v.sid).catch(()=>{}); // Any subsequent webhook also hangs up.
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
    if (digit==='0') return this.review(c,'Requested a person by phone');
    if (v.stage==='confirm' && digit==='1') {
      const change=v.choice;
      if (!desk.rules(c).actions.includes(change.action) ||
          (change.action==='reattempt' && !dates(desk.now()).includes(v.date)))
        return this.review(c,'Voice offer expired or restricted');
      v.stage='queued';delete v.choice;
      desk.log(c,'Customer confirmed by phone · '+change.action);
      return desk.commit(c,change,v.mode==='live');
    }
    if (++v.step>6) return this.review(c,'Voice input limit reached');
    if (v.stage==='confirm' && digit==='2') {
      v.stage='menu';delete v.choice;desk.log(c,'Voice selection withdrawn');return;
    }
    if (v.stage!=='menu') return this.review(c,'Unknown voice selection');
    if (/^[123]$/.test(digit) && v.retry)
      v.choice={action:'reattempt',payload:{date:v.date,slot:slots[Number(digit)-1],note:'Customer confirmed by phone'}};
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
      if (command==='voice-demo') {
        if (!await this.begin(c,'demo')) throw new Failure(409);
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
  expired(c,now) {return active(c.voice) && now-c.voice.started>180000;}
}
