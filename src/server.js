import http from 'node:http';
import { createReadStream,readFileSync,statSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { timingSafeEqual } from 'node:crypto';
import { openVault } from './postgres.js';
import { dataKey } from './store.js';
import { Desk,reasons } from './agent.js';
import { Failure } from './tms.js';
import { sample,seed } from './demo.js';
import { languages } from './words.js';
import { dates } from './understand.js';
import { configuredInterpreter } from './interpret.js';
import {choices} from './choices.js';
import { Previews } from './preview.js';
import { runSuite } from './lab/index.js';
import {createProviders} from './providers.js';
import {scenarios,scenario,exampleTurn} from './scenarios.js';
import {checkout,adjudicate} from './payments.js';

const revision=/^[0-9a-f]{40}$/i.test(process.env.RENDER_GIT_COMMIT||'')?process.env.RENDER_GIT_COMMIT.slice(0,12):undefined;
const types={html:'text/html',js:'text/javascript',css:'text/css',svg:'image/svg+xml',txt:'text/plain'};
const assets=new Set(['index.html','app.js','panels.js','style.css','chat.html','chat.js','mark.svg',
  'studio.js','studio.css','checkout.js','playback.js','call.js','call-privacy.js','call-session.js','call.css','listening.js','output.js','mira.svg',
  'offline-speech.js','speech/worker.js','speech/pcm.js','speech/engine.js','speech/LICENSE.txt']);
const speechData=new Map([['speech/en-0.15.bin','application/octet-stream'],['speech/vosk.js',types.js]]);
const json='application/json';
function headers(type,worker=false) {
  const script=worker?"script-src 'self' 'wasm-unsafe-eval'; ":"";
  return {'Content-Type':type,'Cache-Control':'no-store',
    'Content-Security-Policy':"default-src 'self'; "+script+"media-src 'self' blob:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
    'X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'};
}
function send(res,status,obj,type=json,worker=false) {
  res.writeHead(status,headers(type+'; charset=utf-8',worker));
  res.end(type===json?JSON.stringify(obj):obj);
}
function speechFile(res,file) {
  const path=new URL('../public/'+file,import.meta.url);
  const cache=file.endsWith('.bin')?'public, max-age=31536000, immutable':'public, max-age=86400';
  res.writeHead(200,{...headers(speechData.get(file)),'Content-Length':statSync(path).size,'Cache-Control':cache});
  const stream=createReadStream(path);
  res.on('close',()=>stream.destroy());
  stream.on('error',()=>res.destroy()).pipe(res);
}
function string(value,max=1500) {
  if (typeof value!=='string' || !value.trim() || value.length>max) throw new Failure(400);
  return value.trim();
}
async function body(req,form=false) {
  if (req.method!=='POST') return {};
  if (!req.headers['content-type']?.startsWith(form?'application/x-www-form-urlencoded':json)) throw new Failure(415);
  let size=0, parts=[];
  for await (const chunk of req) {
    size+=chunk.length;
    if (size>16000) throw new Failure(413);
    parts.push(chunk);
  }
  try {
    const raw=Buffer.concat(parts).toString();
    if (form) {
      const fields=new URLSearchParams(raw);
      if (fields.size!==new Set(fields.keys()).size) throw new Failure(400);
      return Object.fromEntries(fields);
    }
    const value=JSON.parse(raw);
    if (!value || Array.isArray(value) || typeof value!=='object') throw new Error();
    return value;
  } catch {throw new Failure(400);}
}
import {summary,detail,report,audit} from './operations.js';
const equal=(a,b)=>Buffer.byteLength(a)===Buffer.byteLength(b) && timingSafeEqual(Buffer.from(a),Buffer.from(b));
function checkDeskOrigin(req,simulation=false) {
  const origin=req.headers.origin;
  if (origin===undefined) return; // Service clients still need their bearer token.
  let url;
  try {url=new URL(origin);} catch {throw new Failure(403);}
  if (url.origin!==origin || !['http:','https:'].includes(url.protocol)) throw new Failure(403);
  if (url.host===req.headers.host) return;
  // External rewrites can preserve the browser's Origin and replace Host. Only
  // isolated, synthetic rooms use this path. Never trust X-Forwarded-Host for ops.
  const site=req.headers['sec-fetch-site'];
  if (simulation && /^https:\/\/[a-z0-9-]+\.vercel\.app$/.test(origin) &&
      req.headers['x-relay-client']==='desk' && (!site||site==='same-origin')) return;
  throw new Failure(403);
}
export function api(root,{token='',key:primaryKey='',evalOn=false,health:primaryHealth={},previews=false}={}) {
  const pool=previews&&token?new Previews():null;
  const server=http.createServer(async(req,res)=>{
    try {
      const url=new URL(req.url,'http://local');
      const path=url.pathname;
      const file=path==='/'?'index.html':path.slice(1);
      const post=req.method==='POST';
      if (!post && speechData.has(file)) return speechFile(res,file);
      if (!post && assets.has(file))
        return send(res,200,readFileSync(new URL('../public/'+file,import.meta.url)),types[file.split('.').pop()],file==='speech/worker.js');
      if (path==='/healthz') return send(res,root.store.available?200:503,{ok:root.store.available,revision});
      if (!root.store.available) throw new Failure(503);
      const voice=path.match(/^\/api\/voice\/([a-f0-9-]{36})\/([a-f0-9-]{36})\/(menu|status|key-[1-6])$/);
      if (post && voice) {
        const xml=await root.voice.callback(req.url,voice,req.headers['x-twilio-signature'],await body(req,true));
        return send(res,200,xml,'text/xml');
      }
      const b=await body(req);
      const auth=req.headers.authorization||'';
      if (post && path==='/api/preview' && pool) {
        checkDeskOrigin(req,true);
        return send(res,200,{token:await pool.create()});
      }
      const evaluation=path.startsWith('/api/eval/');
      const trial=pool&&!evaluation?await pool.match(auth,path==='/api/chat'?b:null,post,path,b):null;
      const desk=trial||root;
      if (trial&&root.providers?.preview&&!trial.providers) {
        // Share only the approved, server-rendered cache with preview rooms.
        trial.providers=root.providers;
        if (root.ai.provider==='gemini') trial.ai=root.ai;
      }
      const key=trial?'':primaryKey;
      const health=trial?{status:'Local simulator',storage:'Temporary demo',provider:'local',voice:'Voice simulator'}:primaryHealth;
      const scope=desk.scope(key);
      const own=id=>{
        const c=desk.get(id);
        if (c.tenant!==scope) throw new Failure(404);
        return c;
      };
      if (evaluation) {
        if (!evalOn || !post) throw new Failure(404);
        if (path==='/api/eval/conversations') {
          const awb=string(b.awb,80), k=string(b.tms_api_key,512);
          if (!/^[A-Za-z0-9_-]+$/.test(awb) || /[\r\n]/.test(k)) throw new Failure(400);
          const c=await desk.start(awb,k);
          return send(res,200,{conversation_id:c.id,messages:desk.stopped(c)?[]:c.messages.slice(0,1).map(({text})=>({text}))});
        }
        const match=path.match(/^\/api\/eval\/conversations\/([a-f0-9-]+)\/messages$/);
        if (!match || !desk.get(match[1]).evalOpened) throw new Failure(404);
        const messages=await desk.receive(match[1],string(b.text));
        return send(res,200,{messages});
      }
      if (path==='/api/chat' && post) {
        const c=own(b.id);
        if (!equal(string(b.ticket,64),c.ticket)) throw new Failure(404);
        if (b.payment!==undefined) {
          if (Object.keys(b).some(k=>!['id','ticket','payment','version'].includes(k))) throw new Failure(400);
          await checkout(desk,c.id,b.payment,b.version);
        } else if (b.text!==undefined) await desk.receive(c.id,string(b.text),b.revision);
        const p=desk.payment(c);
        const payment=p.demo&& (p.available||c.pay)?{state:p.state,available:p.available,required:p.required,
          pending:p.pending,locked:p.locked,paid:p.paid,brand:c.brand,amount:c.amount,version:p.version,
          demo:true,history:c.pay?.history||[]}:undefined;
        return send(res,200,{messages:c.messages,brand:c.brand,awb:c.awb,lang:c.lang,state:c.state,payment,choices:choices(desk,c)});
      }
      if (!trial && token && !equal(auth,'Bearer '+token)) {
        if (pool&&!post&&path==='/api/desk'&&(auth==='Bearer'||!auth||auth.startsWith('Bearer preview_')))
          return send(res,401,{preview:true});
        throw new Failure(401);
      }
      if (!token && !/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(req.headers.host||'')) throw new Failure(403);
      if (post) checkDeskOrigin(req,!!trial);
      if (post && path==='/api/lab/run') return send(res,200,await runSuite(b.suite));
      if (post && path==='/api/policies') {
        const saved=await desk.setPolicy(scope,string(b.brand,120),b.rule);
        return send(res,200,saved);
      }
      if (!post && path==='/api/operations') {
        const all=[...desk.cases.values()].filter(c=>c.tenant===scope);
        return send(res,200,{operations:audit(all)});
      }
      if (!post && path==='/api/desk') {
        const all=[...desk.cases.values()].filter(c=>c.tenant===scope);
        const now=desk.now();
        const stats=report(all,now,desk);
        const transport=desk.clients.get(scope)?.metrics?.();
        return send(res,200,{stats,rows:all.map(c=>summary(c,now,desk)).sort((a,b)=>b.updated-a.updated),
          scenarios:!key?scenarios:undefined,
          capabilities:{gemini:desk.ai.provider==='gemini'&&!!desk.providers?.preview,speech:!!desk.providers?.enabled,
            cacheOnly:root.providers?.cacheOnly===true},
          demo:!key,preview:!!trial,brands:desk.policies.list(scope,all),health:{...health,transport,revision},dates:dates(now)});
      }
      if (!key && post && path==='/api/demo') {
        const recipe=scenario(b.scenario);
        if (b.scenario!==undefined&&!recipe) throw new Failure(400);
        const reason=recipe?.reason??b.reason,lang=b.lang??recipe?.lang;
        if (!reasons.includes(reason)||!languages.includes(lang)) throw new Failure(400);
        const row=sample(desk.cases.size+10000,reason,lang,desk.now());
        const brand=recipe?.brand??b.brand,attempt=recipe?.attempt??b.attempt;
        if (brand!==undefined) {
          if (brand==='default'||!Object.hasOwn(desk.policies.list(scope,[...desk.cases.values()].filter(c=>c.tenant===scope)),string(brand,120))) throw new Failure(422);
          row.brand=brand;
        }
        if (attempt!==undefined) {
          if (![1,2,3].includes(attempt)) throw new Failure(422);
          row.attempt_no=attempt;
        }
        const c=desk.ingest(row);
        c.synthetic=true;
        desk.persist(c);
        if (recipe) {c.scenario=recipe.id;desk.log(c,'Scenario · '+recipe.title);desk.persist(c);}
        if (b.pause===true||recipe?.pause) {
          desk.store.put('pause:'+c.awb,true);
          desk.log(c,'Simulation · first verification will fail'); desk.persist(c);
        }
        if (b.drop===true||recipe?.drop) {
          desk.store.put('drop:'+c.awb,true);
          desk.log(c,'Simulation · next write will lose its response'); desk.persist(c);
        }
        await desk.store.flush();
        return send(res,200,{id:c.id});
      }
      const talk=path.match(/^\/api\/cases\/([a-f0-9-]{36})\/call$/);
      if (talk) {
        const c=own(talk[1]);
        if (key||!c.synthetic||c.evalOpened) throw new Failure(403);
        return send(res,200,post?await desk.voice.calls.request(c,b):desk.voice.calls.status(c));
      }
      const match=path.match(/^\/api\/cases\/([a-f0-9-]+)$/);
      if (!match) throw new Failure(404);
      const c=own(match[1]);
      if (post) {
        if (!key && b.command==='simulate') await desk.receive(c.id,string(b.text),b.revision);
        else if (!key&&b.command==='example') {
          const recipe=scenario(c.scenario);
          if (!recipe?.turn || c.replied&&recipe.model) throw new Failure(409);
          await desk.receive(c.id,exampleTurn(c),b.revision,true);
        } else if (!key&&b.command==='checkout') {
          if (Object.keys(b).some(k=>!['command','action','version','owner'].includes(k))) throw new Failure(400);
          await checkout(desk,c.id,b.action,b.version);
        } else if (b.command==='decision') {
          await adjudicate(desk,c.id,string(b.owner,50),b.decision,b.justification,!!trial||!!token||(!key&&scope==='demo'));
        } else if (!key&&b.command==='speech') {
          if (Object.keys(b).some(k=>!['command','step','owner'].includes(k))) throw new Failure(400);
          if (!desk.providers) return send(res,200,{state:'browser'});
          return send(res,200,await desk.providers.speech(desk,c,b.step,trial||undefined));
        }
        else if (!key && ['voice-demo','voice-key','voice-invite','voice-miss'].includes(b.command))
          await desk.voice.simulate(c.id,b.command,b.text,b.step);
        else await desk.ops(c.id,b.command,string(b.owner,50),b.command==='send'?string(b.text):undefined);
      }
      return send(res,200,detail(c,desk.now(),desk));
    } catch (err) {
      const status=err instanceof Failure?err.status:500;
      send(res,status,{error:({400:'Check the submitted fields.',401:'Enter a valid access token.',403:'Access denied.',
        404:'Conversation or route unavailable.',409:'This action is unavailable. Refresh the case or check the owner.',
        422:'Message or setting blocked by desk policy.',429:'A run is already active. Try again shortly.',
        502:'Pilot file unavailable or invalid. Check the archive and retry.',503:'Service temporarily unavailable.'})[status]||'Unable to complete this request.'});
    }
  });
  if (pool) {
    const gc=setInterval(()=>pool.clean(),60000);
    gc.unref();
    server.once('close',()=>{clearInterval(gc);pool.clean(true);});
  }
  return server;
}

export async function launch() {
  const key=process.env.TMS_API_KEY,token=process.env.OPS_TOKEN;
  const host=process.env.HOST||'127.0.0.1',port=Number(process.env.PORT||8787);
  if ((host!=='127.0.0.1'||key) && (!token || token.length<16 || !dataKey()))
    throw new Error('Set OPS_TOKEN (16+ characters) and DATA_KEY or STORAGE_SECRET before serving outside demo mode.');
  const desk=new Desk(await openVault(),{reminder:Number(process.env.REMINDER_MINUTES||60),escalate:Number(process.env.HANDOFF_MINUTES||60)});
  const health={status:key?'Starting':'Local simulator',storage:desk.store.backend};
  if (!key) await seed(desk);
  await desk.store.flush();
  desk.ai=configuredInterpreter();
  desk.providers=createProviders(desk.store);
  health.provider=desk.ai.provider==='gemini'?'local + cache':desk.ai.provider;
  // Keep dialing disconnected even if a legacy environment enables voice.
  health.voice=key?'Chat reminders':'Voice simulator';
  const server=api(desk,{token,key,evalOn:process.env.ENABLE_EVAL==='true',health,
    previews:process.env.PUBLIC_DEMO==='true'});
  server.listen(port,host,()=>console.log('Relay listening on port '+port));
  async function timers() {
    try {await desk.store.flush();await desk.tick();} catch {console.warn('Timer pass failed');}
    setTimeout(timers,15000);
  }
  timers();
  if (key) {
    const tenant=desk.connect(key);
    async function poll() {
      try {
        health.status='Syncing';
        for await (const page of desk.client(tenant).pages()) {
          for (const row of page) desk.ingest(row,tenant);
          await desk.store.flush();
          health.last=Date.now();
        }
        health.status='Connected';
      } catch {health.status='Retrying';}
      setTimeout(poll,60000);
    }
    poll();
  }
}
if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) launch();
