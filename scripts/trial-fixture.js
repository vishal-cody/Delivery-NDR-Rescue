// Isolated rehearsal only. No listener, dialer, credentials or real destinations.
// The SDK constructs and verifies TwiML fixtures entirely in this process.
import {randomBytes,randomUUID} from 'node:crypto';
import twilio from 'twilio';
import {Desk} from '../src/agent.js';
import {sample} from '../src/demo.js';
import {Store} from '../src/store.js';
import {createProviders} from '../src/providers.js';
import {spokenWords} from '../src/calls.js';
import {Failure} from '../src/tms.js';

const origin='https://relay.invalid/';
const fixtureVoice='FixtureVoice01',model='eleven_flash_v2_5';
const clock=Date.parse('2026-12-22T10:00:00+05:30');
const tag=prefix=>prefix+randomBytes(16).toString('hex');
const responses={
  en:{press:'Press',instead:'Please use private chat to finish this step. Goodbye.',retry:'Please try again or use the keypad.'},
  hi:{press:'दबाएँ',instead:'कृपया यह चरण निजी चैट में पूरा करें। धन्यवाद।',retry:'फिर से बोलें या कीपैड का उपयोग करें।'},
  hinglish:{press:'दबाएँ',instead:'इस step को private chat में पूरा करें। धन्यवाद।',retry:'फिर से बोलें या keypad इस्तेमाल करें।'},
  ta:{press:'அழுத்தவும்',instead:'இந்தப் படியைத் தனிப்பட்ட அரட்டையில் முடிக்கவும். நன்றி.',retry:'மீண்டும் சொல்லுங்கள் அல்லது விசைப்பலகையைப் பயன்படுத்துங்கள்.'}
};
const stopLabel={en:'Stop contact',hi:'संपर्क बंद करें',hinglish:'Contact band karein',ta:'தொடர்பை நிறுத்து'};
const reserved=new Set(['AccountSid','CallSid','SpeechResult','Confidence','Digits']);
function say(node,f,text) {
  if (text) node.say({language:f.language,voice:'Google.'+f.language+'-Standard-A'},text);
}
function menu(f) {
  return f.keys.map(({digit,label})=>{
    const what=digit==='9'?stopLabel[f.lang]:label;
    return f.lang==='en'?`${what}, press ${digit}`:`${what}, ${digit} ${responses[f.lang].press}`;
  }).join('. ')+'.';
}
// Eight silent MPEG-1 layer III mono frames. This exercises MP3 transfer,
// never claims to contain synthesized speech and never uses a voice account.
function silence() {
  const frame=Buffer.alloc(417);
  frame.writeUInt32BE(0xfffb90c0);
  return Buffer.concat(Array(8).fill(frame)).toString('base64');
}

export class TrialRehearsal {
  #secret=randomBytes(32).toString('hex');
  #account=tag('AC');
  #call=tag('CA');
  #routes=new Set();
  #tail=Promise.resolve();
  #clip;
  constructor({lang='en',scenario='delivery',silentFixture=false,now=()=>clock}={}) {
    const store=new Store();
    this.desk=new Desk(store,{now,makeClient:()=>{throw Error('Only the simulator is available');}});
    this.desk.providers=createProviders(store,{ELEVENLABS_VOICE_ID:fixtureVoice,ELEVENLABS_MODEL_ID:model});
    const reason=scenario==='address'?'ADDRESS_ISSUE':'CUSTOMER_NOT_REACHABLE';
    const row={...sample(132,reason,lang,now()),brand:scenario==='advance'?'Asha Studio':'Mango Market',attempt_no:1};
    this.c=this.desk.ingest(row);
    this.c.synthetic=true;
    this.silentFixture=silentFixture;
    this.next=origin+randomUUID()+'/start';
    this.hops=0;
    this.until=now()+600000;
  }
  close() {this.#clip=null;this.desk.store.db.close();}
  snapshot() {return this.desk.client('demo').snapshot(this.c.awb);}
  // A fixture generator, separate from the validator. All identifiers are
  // synthetic and each action URL is single-use and scoped to this call.
  packet(fields={},url=this.next) {
    if (!url) throw new Failure(409);
    const params={AccountSid:this.#account,CallSid:this.#call,...fields};
    return {url,params,signature:twilio.getExpectedTwilioSignature(this.#secret,url,params)};
  }
  post(message) {
    const run=this.#tail.then(()=>this.#handle(message));
    this.#tail=run.catch(()=>{});
    return run;
  }
  send(fields) {return this.post(this.packet(fields));}
  #active() {return this.desk.voice.calls.active(this.c)&&this.desk.now()<this.until;}
  media(url) {
    const clip=this.#clip;
    if (!clip||clip.url!==url||this.desk.now()>=clip.until||!this.#active()) throw new Failure(404);
    return {type:'audio/mpeg',body:Buffer.from(clip.audio,'base64')};
  }
  async #handle({url,params:p,signature}) {
    if (!signature||typeof signature!=='string'||typeof url!=='string'||!p||p.AccountSid!==this.#account||p.CallSid!==this.#call||
        !Object.entries(p).every(([name,v])=>reserved.has(name)&&typeof v==='string'&&v.length<=420)||
        !twilio.validateRequest(this.#secret,signature,url,p)) throw new Failure(403);
    const digits=p.Digits||'',text=(p.SpeechResult||'').trim();
    const stopping=digits==='9'||spokenWords(text)==='STOP';
    const initial=!this.frame;
    if (!this.next||url!==this.next&&!(stopping&&this.#routes.has(url))) throw new Failure(409);
    if (initial&&(digits||text||p.Confidence!==undefined)) throw new Failure(400);
    const calls=this.desk.voice.calls;
    const issue=b=>calls.request(this.c,{session:this.frame.session,step:this.frame.step,...b});
    const out=new twilio.twiml.VoiceResponse();
    this.#clip=null;
    this.next=null;
    this.hops++;
    if (!initial) this.#routes.add(url);
    let warning='';
    if (this.desk.now()>=this.until||!initial&&!stopping&&!this.#active()) {
      if (!initial) await issue({action:'end',reason:'timeout'});
      out.hangup();
      return out.toString();
    }
    if (initial) {
      this.frame=await calls.request(this.c,{action:'start',lang:this.c.lang,
        providers:this.silentFixture,revision:this.c.messages.length});
    } else if (stopping) {
      this.frame=await issue({action:'key',digit:'9'});
    } else if (!digits&&!text) {
      if (this.silent) {
        say(out,this.frame,this.frame.goodbye);
        await issue({action:'end',reason:'silence'});
        out.hangup();
        return out.toString();
      }
      this.silent=true;warning=this.frame.still;
    } else {
      this.silent=false;
      // Confidence may be absent. An uncertain transcript cannot approve a
      // booking. A single displayed digit is the deterministic fallback.
      const confidence=/^(?:0(?:\.\d+)?|1(?:\.0+)?|\.\d+)$/.test(p.Confidence||'')?Number(p.Confidence):0;
      const okDigit=!text&&this.frame.keys.some(k=>k.digit===digits);
      const okSpeech=!digits&&text&&confidence>=(this.frame.kind==='confirm'?.85:.60);
      try {
        if (okDigit) this.frame=await issue({action:'key',digit:digits});
        else if (okSpeech) this.frame=await issue({action:'turn',text,source:'microphone',confidence});
        else warning=responses[this.frame.lang].retry;
      } catch (e) {
        if (e.status!==422) throw e;
        warning=responses[this.frame.lang].retry;
      }
    }
    const f=this.frame;
    if (f.ended) {
      if (!['stopped','hangup','human'].includes(f.kind)) say(out,f,f.prompt);
    } else if (f.privateText||f.kind==='payment'||f.payment?.pending||f.payment?.locked) {
      say(out,f,responses[f.lang].instead);
      await issue({action:'end',reason:'hangup'});
    } else if (this.hops>=10) {
      say(out,f,f.goodbye);
      await issue({action:'end',reason:'timeout'});
    } else {
      this.next=origin+randomUUID()+'/gather';
      const input=out.gather({input:'dtmf speech',language:f.language,method:'POST',numDigits:1,
        timeout:5,speechTimeout:1,actionOnEmptyResult:true,action:this.next});
      say(input,f,warning);
      if (this.silentFixture&&f.canSpeak) {
        // Pre-populate only this synthetic prompt in this in-memory store.
        await this.desk.providers.cache.run('speech',[fixtureVoice,model,f.language,f.prompt],
          async()=>({state:'ready',audio:silence(),times:[]}));
        const clip=await issue({action:'speech'});
        if (clip.cached&&clip.state==='ready') {
          this.#clip={url:origin+randomUUID()+'.mp3',audio:clip.audio,until:this.desk.now()+30000};
          input.play(this.#clip.url);
        }
      }
      if (!this.#clip) say(input,f,f.prompt);
      say(input,f,menu(f));
    }
    out.hangup();
    const xml=out.toString();
    if (Buffer.byteLength(xml)>64*1024) throw new Failure(413);
    return xml;
  }
}
