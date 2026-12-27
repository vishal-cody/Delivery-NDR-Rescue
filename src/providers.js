import {today} from './understand.js';
import {voiceView} from './voice.js';
import {Failure} from './tms.js';

function limit(raw,fallback,max) {
  if (raw===undefined||raw==='') return fallback;
  if (!/^\d+$/.test(String(raw))) return 0;
  return Math.min(max,Number(raw));
}

// One allowance for every preview and operator combined. Reserve before a
// network request even if the provider never returns a receipt.
export class Allowance {
  constructor(store,env=process.env,now=Date.now) {
    this.store=store;this.now=now;
    this.caps={gemini:limit(env.GEMINI_DAILY_CALLS,12,1000),speech:limit(env.SPEECH_DAILY_CHARACTERS,1600,50000)};
    this.room={gemini:limit(env.GEMINI_ROOM_CALLS,2,10),speech:limit(env.SPEECH_ROOM_CHARACTERS,850,4000)};
    this.counters=new WeakMap();
  }
  async reserve(kind,n,room) {
    const day=today(this.now());
    const prior=this.store.get('usage:providers');
    const tally=prior?.day===day?prior:{day,gemini:0,speech:0};
    const usage=room&&this.counters.get(room);
    const local=usage?.day===day?usage:{day,gemini:0,speech:0};
    if (!Object.hasOwn(this.caps,kind)||!Number.isSafeInteger(n)||n<1||
      n+tally[kind]>this.caps[kind] || (room&&n+local[kind]>this.room[kind])) return false;
    tally[kind]+=n;
    if (room) {local[kind]+=n;this.counters.set(room,local);}
    this.store.put('usage:providers',tally);
    await this.store.flush();
    return true;
  }
}

// Only server-rendered speech is cacheable. No customer content, case
// identifiers or supplier metadata are included in this shared, bounded cache.
export class PromptCache {
  constructor(store,now=Date.now) {this.store=store;this.now=now;this.pending=new Map();}
  async run(group,identity,produce) {
    const key=this.store.ref(JSON.stringify([group,identity]));
    const id='cache:'+group+':'+(parseInt(key.slice(0,6),16)%24);
    const prev=this.store.get(id);
    if (prev?.key===key&&prev.until>this.now()) return {...prev.value,cached:true};
    // A missing producer means a read-only lookup. Never reserve a credit,
    // join an in-flight request or refresh expired data on a miss.
    if (!produce) return {state:group==='speech'?'browser':'skipped'};
    if (this.pending.has(key)) {
      const data=await this.pending.get(key);
      return {...data,cached:data.state==='ready'||data.state==='suggested'};
    }
    const job=(async()=>{
      const value=await produce();
      if (['ready','suggested'].includes(value.state)) {
        this.store.put(id,{key,until:this.now()+86400000,value});
        await this.store.flush();
      }
      return value;
    })();
    this.pending.set(key,job);
    try {return await job;} finally {this.pending.delete(key);}
  }
}

// The ₹0 runtime supplies no provider transport. Tests can inject a fixture
// transport to exercise the full adapter, including its existing cost limits.
export function createProviders(store,env=process.env,request) {
  const allowance=new Allowance(store,env),cache=new PromptCache(store);
  const cacheOnly=!request;
  if (cacheOnly) {
    allowance.caps={gemini:0,speech:0};
    allowance.room={gemini:0,speech:0};
  }
  const preview=env.PROVIDER_DEMO_ENABLED==='true';
  const id=env.ELEVENLABS_VOICE_ID,model=env.ELEVENLABS_MODEL_ID||'eleven_flash_v2_5';
  const key=cacheOnly?undefined:env.ELEVENLABS_API_KEY;
  const enabled=!!((cacheOnly||key)&&/^[\w-]{10,64}$/.test(id||'')&&['eleven_flash_v2_5','eleven_multilingual_v2','eleven_v3'].includes(model));
  async function synthesize(c,v,room) {
    const language=v.language.slice(0,2);
    const text=v.prompt;
    const units=Array.from(text).length;
    if (!units||units>650||!await allowance.reserve('speech',units,room)) return {state:'limited'};
    try {
      const res=await request('https://api.elevenlabs.io/v1/text-to-speech/'+id+'/with-timestamps?output_format=mp3_44100_128',{
        method:'POST',headers:{'xi-api-key':key,'Content-Type':'application/json'},redirect:'error',
        body:JSON.stringify({model_id:model,text,...(model!=='eleven_multilingual_v2'?{language_code:language}:{})}),
        signal:AbortSignal.timeout(11000)});
      if (!res.ok) return {state:'unavailable',units};
      const x=await res.json();
      const audio=x.audio_base64;
      if (typeof audio!=='string'||audio.length>1300000||audio.length<100||!/^[a-zA-Z0-9+/]+=*$/.test(audio))
        return {state:'unavailable',units};
      const a=x.alignment;
      const times=a?.character_start_times_seconds;
      const exact=Array.isArray(a?.characters)&&a.characters.join('')===text&&Array.isArray(times)&&
        times.length===a.characters.length&&times.every((v,i)=>Number.isFinite(v)&&v>=0&&(!i||v>=times[i-1]));
      return {state:'ready',audio,times:exact?times:[],units,
        credits:Number(res.headers?.get('character-cost')||res.headers?.get('x-character-count'))||null};
    } catch {return {state:'unavailable',units};}
  }
  async function render(desk,c,v,room) {
      const result=await cache.run('speech',[id,model,v.language,v.prompt],cacheOnly?undefined:()=>synthesize(c,v,room));
      if (result.state==='browser') return result;
      await desk.serial(c.id,row=>{
        if (result.cached) row.speechHits=(row.speechHits||0)+1;
        else if (result.units) {
          row.speechChars=(row.speechChars||0)+result.units;
          row.speechCalls=(row.speechCalls||0)+1;
          row.speechCredits=(row.speechCredits||0)+(result.credits||0);
        }
        desk.log(row,'Speech · '+(result.cached?'cache hit':result.state));
      });
      return result;
  }
  return {preview,allowance,cache,enabled,cacheOnly,
    async converse(desk,c,session,step,room) {
      const {language,prompt}=desk.voice.calls.speechFrame(c,session,step);
      if (!enabled||(room&&!preview)) return {state:'browser'};
      const result=await render(desk,c,{language,prompt},room);
      desk.voice.calls.speechFrame(c,session,step);
      return {...result,step};
    },
    async speech(desk,c,step,room) {
      const v=voiceView(c);
      if (!v?.active||v.mode!=='demo'||v.step!==step||desk.stopped(c)||c.tenant!=='demo'||c.evalOpened)
        throw new Failure(409);
      if (!enabled||(room&&(!preview||c.scenario!=='voice'))) return {state:'browser'};
      const result=await render(desk,c,v,room);
      if (desk.stopped(c)||!voiceView(c)?.active||c.voice.step!==step) throw new Failure(409);
      return {...result,step};
    }};
}
