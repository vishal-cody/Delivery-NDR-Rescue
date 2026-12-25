import {test} from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {Store} from '../src/store.js';
import {Desk} from '../src/agent.js';
import {sample} from '../src/demo.js';
import {api} from '../src/server.js';
import {Previews} from '../src/preview.js';

test('public demo has per-session cases, chat tickets, policies and isolated write recovery',async t=>{
  const store=new Store();
  const desk=new Desk(store);
  const root=desk.ingest(sample(982,'COD_NOT_READY','en',Date.now()),desk.scope('sandbox'));
  const server=api(desk,{token:'operator',key:'sandbox',previews:true,evalOn:true});
  server.listen(0,'127.0.0.1');await once(server,'listening');
  t.after(()=>{server.close();store.db.close();});
  const request=(route,token='',data)=>fetch('http://127.0.0.1:'+server.address().port+'/api/'+route,{
    headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},
    method:data?'POST':'GET',body:JSON.stringify(data)
  });
  const query=async(...args)=>{
    const r=await request(...args);
    assert.equal(r.status,200,args[0]);
    return r.json();
  };
  assert.equal((await (await request('desk')).json()).preview,true);
  const {token:a}=await query('preview','',{});
  const {token:b}=await query('preview','',{});
  assert.notEqual(a,b);
  const trial=await query('desk',a);
  assert.equal(trial.preview,true);
  assert.equal(trial.stats.total,36);
  assert.ok(!JSON.stringify(trial).includes(root.id));
  assert.equal((await request('cases/'+root.id,a)).status,404);
  const {id}=await query('demo',a,{lang:'en',reason:'CUSTOMER_NOT_REACHABLE',drop:true,pause:true});
  assert.equal((await request('cases/'+id,b)).status,404);
  assert.equal((await request('cases/'+id,'operator')).status,404);
  const call=data=>query('cases/'+id,a,data);
  const first=await call({command:'voice-demo'});
  assert.ok(first.voice.active);
  assert.equal((await request('chat','',{id,ticket:root.ticket})).status,404);
  const chat=await query('chat','',{id,ticket:first.ticket});
  assert.equal(chat.messages.length,1);
  assert.ok(!chat.voice);
  const picked=await call({command:'voice-key',text:'3',step:1});
  assert.equal(picked.voice.stage,'confirm');assert.equal(picked.operations.length,0);
  const awaiting=await call({command:'voice-key',text:'1',step:2});
  assert.equal(awaiting.state,'review');assert.equal(awaiting.operations[0].phase,'unverified');
  const verified=await call({command:'reconcile',owner:'Ops'});
  assert.equal(verified.state,'resolved');assert.equal(verified.operations.length,1);
  assert.equal(verified.operations[0].retries,1);
  assert.equal(verified.operations[0].key,awaiting.operations[0].key);
  assert.equal(verified.operations[0].phase,'verified');
  assert.equal((await query('desk',b)).stats.total,36);
  assert.equal((await query('desk','operator')).stats.total,1);
  assert.equal((await request('demo','operator',{lang:'en',reason:'COD_NOT_READY'})).status,404);
  assert.equal((await request('eval/conversations/'+id+'/messages',a,{text:'yes'})).status,404);
  assert.equal(desk.cases.size,1);
});
test('preview pool is bounded, inactive rooms expire and invalid credentials have no access',async()=>{
  let now=Date.now();
  const pool=new Previews({limit:1,now:()=>now,ttl:500});
  const token=await pool.create();
  assert.equal(await pool.match('Bearer bad-key'),undefined);
  await assert.rejects(()=>pool.create(),e=>e.status===429);
  now+=501;
  assert.equal(await pool.match('Bearer '+token),undefined);
  assert.equal(pool.rooms.size,0);
});
