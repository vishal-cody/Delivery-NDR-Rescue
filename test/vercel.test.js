import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {once} from 'node:events';
import {api} from '../src/server.js';
import {Desk} from '../src/agent.js';
import {Store} from '../src/store.js';
import {sample} from '../src/demo.js';
import {Simulator} from '../src/tms.js';

const config=JSON.parse(readFileSync(new URL('../vercel.json',import.meta.url)));
const web='https://delivery-ndr-rescue.vercel.app';
const backend='https://relay-ndr-pilot.onrender.com';

// Route locally using the two actual static-host rules. No Vercel deployment,
// external TMS traffic, phone call or live account is needed for this check.
function route(path) {
  const rule=config.rewrites.find(r=>r.source===path||
    (r.source==='/api/:path*'&&path.startsWith('/api/')));
  assert.ok(rule,'Missing rewrite for '+path);
  const target=rule.destination.replace(':path*',path.slice(5));
  assert.equal(target,backend+path);
  return new URL(target).pathname;
}
async function proxy(t) {
  const store=new Store();
  const fixed=Date.parse('2026-12-22T04:30:00Z');
  const transport=new Simulator(store);
  const event=sample(214,'CUSTOMER_NOT_REACHABLE','en',fixed);
  transport.lookup=async awb=>{assert.equal(awb,event.awb);return event;};
  const desk=new Desk(store,{now:()=>fixed,makeClient:()=>transport});
  const server=api(desk,{previews:true,token:'protected',evalOn:true});
  server.listen(0,'127.0.0.1');await once(server,'listening');
  t.after(()=>{server.close();store.db.close();});
  const request=async(path,{data,token,origin=web,extra={}}={})=>{
    const result=await fetch('http://127.0.0.1:'+server.address().port+route(path),{
      method:data?'POST':'GET',body:JSON.stringify(data),
      headers:{'Content-Type':'application/json','X-Relay-Client':'desk',
        Origin:origin,'X-Forwarded-Host':new URL(web).host,
        ...(token?{Authorization:'Bearer '+token}:{}),...extra}
    });
    assert.equal(result.headers.get('cache-control'),'no-store');
    assert.equal(result.headers.get('access-control-allow-origin'),null);
    return {status:result.status,...await result.json()};
  };
  return {request,transport,event,desk};
}

test('static build publishes only the browser app and keeps the deployment API on Render',()=>{
  assert.equal(config.framework,null);
  assert.equal(config.installCommand,'');
  assert.equal(config.outputDirectory,'public');
  assert.equal(config.buildCommand,'node scripts/check-static.js');
  assert.equal(config.rewrites.length,2);
  assert.ok(config.headers[0].headers.some(h=>h.key==='Referrer-Policy'&&h.value==='no-referrer'));
  assert.ok(config.headers[0].headers.some(h=>h.key==='Cache-Control'&&h.value==='no-store'));
});
test('rewritten requests keep the demo token and customer ticket scoped to one room',async t=>{
  const {request,desk}=await proxy(t);
  assert.ok((await request('/healthz')).ok);
  assert.equal((await request('/api/desk')).preview,true);
  const {token}=await request('/api/preview',{data:{}});
  assert.ok(token?.startsWith('preview_'));
  const data={reason:'ADDRESS_ISSUE',lang:'ta'};
  const {id}=await request('/api/demo',{data,token});
  assert.ok(id);
  const trial=await request('/api/cases/'+id,{token});
  assert.equal(trial.lang,'ta');
  const chat=await request('/api/chat',{data:{id,ticket:trial.ticket,text:'STOP'}});
  assert.equal(chat.state,'stopped');
  assert.equal((await request('/api/cases/'+id,{token})).state,'stopped');
  assert.equal(desk.cases.size,0);
  assert.equal((await request('/api/demo',{data,token:'protected'})).status,403);
  for (const origin of ['null','http://bad.vercel.app','https://desk.vercel.app.example.org','https://elsewhere.invalid']) {
    assert.equal((await request('/api/preview',{origin,data:{}})).status,403);
    assert.equal((await request('/api/demo',{origin,token,data})).status,403);
  }
  assert.equal((await request('/api/preview',{data:{},extra:{'X-Relay-Client':''}})).status,403);
});
test('both rewritten evaluator POSTs preserve the payload, await a receipt and deduplicate confirmation',async t=>{
  const {request,transport,event}=await proxy(t);
  const start='/api/eval/conversations';
  const {conversation_id:id,messages}=await request(start,{data:{awb:event.awb,tms_api_key:'mock-tenant'}});
  assert.ok(id && messages[0].text);
  const send=text=>request(start+'/'+id+'/messages',{data:{text}});
  assert.ok((await send('kal shaam')).messages[0].text);
  assert.equal(transport.snapshot(event.awb).timeline.length,0);
  assert.ok((await send('haan')).messages[0].text);
  await send('haan');
  const saved=transport.snapshot(event.awb);
  assert.deepEqual(saved.next_attempt,{date:'2026-12-23',slot:'evening',note:'Customer confirmed in Dellivery chat'});
  assert.equal(saved.timeline.length,1);
});
