import http from 'node:http';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { timingSafeEqual } from 'node:crypto';
import { openVault } from './postgres.js';
import { dataKey } from './store.js';
import { Desk,brands,reasons } from './agent.js';
import { Failure } from './tms.js';
import { sample,seed } from './demo.js';
import { languages } from './words.js';
import { dates } from './understand.js';
import { configuredInterpreter } from './interpret.js';

const types={html:'text/html',js:'text/javascript',css:'text/css',svg:'image/svg+xml'};
const assets=new Set(['index.html','app.js','style.css','chat.html','chat.js','mark.svg']);
const json='application/json';
function send(res,status,obj,type=json) {
  res.writeHead(status,{'Content-Type':type+'; charset=utf-8','Cache-Control':'no-store',
    'Content-Security-Policy':"default-src 'self'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
    'X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'});
  res.end(type===json?JSON.stringify(obj):obj);
}
function string(value,max=1500) {
  if (typeof value!=='string' || !value.trim() || value.length>max) throw new Failure(400);
  return value.trim();
}
async function body(req) {
  if (req.method!=='POST') return {};
  if (!req.headers['content-type']?.startsWith(json)) throw new Failure(415);
  let size=0, parts=[];
  for await (const chunk of req) {
    size+=chunk.length;
    if (size>16000) throw new Failure(413);
    parts.push(chunk);
  }
  try {
    const value=JSON.parse(Buffer.concat(parts).toString());
    if (!value || Array.isArray(value) || typeof value!=='object') throw new Error();
    return value;
  } catch {throw new Failure(400);}
}
const rescue=['reattempt','address_update','prepaid'];
const money=name=>Math.max(0,Number(process.env[name]||0)||0);
function report(cases) {
  let contacted=0,replied=0,rescued=0,within=0,pending=0,sent=0,taken=0,returned=0;
  const times=[];
  for (const c of cases) {
    const first=c.messages[0];
    if (first) {contacted++; if (first.at-c.failed<=1800000 && c.failed<=first.at) within++;}
    if (c.replied) replied++;
    sent+=c.messages.filter(m=>m.sender!=='customer').length;
    if (c.events.some(e=>e.label.startsWith('Human takeover'))) taken++;
    if (c.resolved) times.push(c.resolved-c.created);
    if (c.operations.some(o=>rescue.includes(o.action) && o.phase==='verified')) rescued++;
    if (c.operations.some(o=>o.action==='rto' && o.phase==='verified')) returned++;
    if (c.operations.some(o=>o.phase!=='verified')) pending++;
  }
  times.sort((a,b)=>a-b);
  const mid=times.length/2;
  const median=times.length?(times[Math.ceil(mid)-1]+times[Math.floor(mid)])/2:null;
  const cost=money('MESSAGE_INR')*sent+money('TAKEOVER_INR')*taken+money('FIXED_INR');
  return {total:cases.length,contacted,replied,resolved:times.length,within,rescued,returned,median,sent,taken,pending,
    rescuePct:contacted?100*rescued/contacted:0,cost:rescued && cost?cost/rescued:null};
}
function summary(c) {
  const {id,awb,brand,city,lang,state,reason,updated,outcome,owner}=c;
  const sync=c.operations.some(o=>o.phase!=='verified');
  return {id,awb,brand,city,lang,state,reason,updated,outcome,owner,sync};
}
function detail(c) {
  const {ticket,ndr,events,amount,mode,attempt,created,failed,proposal,messages}=c;
  return {...summary(c),ticket,ndr,events,amount,mode,attempt,created,failed,proposal,messages,
    operations:c.operations.map(({key,action,phase,receipt,payload})=>({key:key.slice(0,8),action,phase,receipt,
      slot:payload.slot,date:payload.date}))};
}
const equal=(a,b)=>Buffer.byteLength(a)===Buffer.byteLength(b) && timingSafeEqual(Buffer.from(a),Buffer.from(b));
export function api(desk,{token='',key='',evalOn=false,health={}}={}) {
  const scope=desk.scope(key);
  const own=id=>{
    const c=desk.get(id);
    if (c.tenant!==scope) throw new Failure(404);
    return c;
  };
  return http.createServer(async(req,res)=>{
    try {
      const url=new URL(req.url,'http://local');
      const path=url.pathname;
      const file=path==='/'?'index.html':path.slice(1);
      const post=req.method==='POST';
      if (!post && assets.has(file))
        return send(res,200,readFileSync(new URL('../public/'+file,import.meta.url)),types[file.split('.').pop()]);
      if (path==='/healthz') return send(res,desk.store.available?200:503,{ok:desk.store.available});
      if (!desk.store.available) throw new Failure(503);
      const b=await body(req);
      if (path.startsWith('/api/eval/')) {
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
        if (b.text!==undefined) await desk.receive(c.id,string(b.text));
        return send(res,200,{messages:c.messages,brand:c.brand,awb:c.awb,lang:c.lang,state:c.state});
      }
      const auth=req.headers.authorization||'';
      if (token && !equal(auth,'Bearer '+token)) throw new Failure(401);
      if (!token && !/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(req.headers.host||'')) throw new Failure(403);
      if (post && req.headers.origin && new URL(req.headers.origin).host!==req.headers.host) throw new Failure(403);
      if (!post && path==='/api/desk') {
        const all=[...desk.cases.values()].filter(c=>c.tenant===scope);
        return send(res,200,{stats:report(all),rows:all.map(summary).sort((a,b)=>b.updated-a.updated),
          demo:!key,brands,health,dates:dates(desk.now())});
      }
      if (!key && post && path==='/api/demo') {
        if (!reasons.includes(b.reason) || !languages.includes(b.lang)) throw new Failure(400);
        const c=desk.ingest(sample(desk.cases.size+10000,b.reason,b.lang,desk.now()));
        if (b.drop===true) {
          desk.store.put('drop:'+c.awb,true);
          desk.log(c,'Simulation · next write will lose its response'); desk.persist(c);
        }
        await desk.store.flush();
        return send(res,200,{id:c.id});
      }
      const match=path.match(/^\/api\/cases\/([a-f0-9-]+)$/);
      if (!match) throw new Failure(404);
      const c=own(match[1]);
      if (post) {
        if (!key && b.command==='simulate') await desk.receive(c.id,string(b.text));
        else await desk.ops(c.id,b.command,string(b.owner,50),b.command==='send'?string(b.text):undefined);
      }
      return send(res,200,detail(c));
    } catch (err) {
      const status=err instanceof Failure?err.status:500;
      send(res,status,{error:({400:'Check the submitted fields.',401:'Enter a valid access token.',403:'Access denied.',
        404:'Conversation or route unavailable.',409:'This action is unavailable. Refresh the case or check the owner.',
        422:'Message blocked by desk policy.',503:'Transport temporarily unavailable.'})[status]||'Unable to complete this request.'});
    }
  });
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
  health.provider=desk.ai.provider;
  const server=api(desk,{token,key,evalOn:process.env.ENABLE_EVAL==='true',health});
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
