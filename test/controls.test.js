import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {Store} from '../src/store.js';
import {Desk} from '../src/agent.js';
import {api} from '../src/server.js';
import {sample} from '../src/demo.js';
import {matches} from '../src/tms.js';

test('same PIN with different house, landmark or city cannot pass verification',()=>{
  const payload={line1:'Flat 8, Cedar Road',landmark:'Town Hall',city:'Jaipur',pincode:'302014'};
  for (const k of Object.keys(payload)) {
    assert.equal(matches({action:'address_update',payload},{address:{...payload,[k]:'different'}}),false);
  }
});
test('operator auth, private chat isolation, simulated lost response, metrics, encrypted storage',async t=>{
  const store=new Store();
  const desk=new Desk(store);
  const c=desk.ingest(sample(0,'COD_NOT_READY','en',Date.now()));
  const d=desk.ingest(sample(1,'COD_NOT_READY','en',Date.now()));
  const server=api(desk,{token:'private'});
  server.listen(0,'127.0.0.1');await once(server,'listening');
  t.after(()=>{server.close();store.db.close();});
  const query=(path,data,auth=false)=>fetch('http://127.0.0.1:'+server.address().port+'/api/'+path,{
    method:data?'POST':'GET',body:data?JSON.stringify(data):undefined,
    headers:{'Content-Type':'application/json',Authorization:auth?'Bearer private':''}
  });
  assert.equal((await query('desk')).status,401);
  assert.equal((await query('chat',{id:c.id,ticket:d.ticket})).status,404);
  store.put('drop:'+c.awb,true);
  for (const text of ['send UPI link','yes']) {
    const res=await query('chat',{id:c.id,ticket:c.ticket,text});
    assert.equal(res.status,200);
  }
  assert.equal(c.state,'resolved');
  assert.ok(c.events.some(e=>e.label.includes('Simulated response lost')));
  assert.equal((await desk.client('demo').read(c.awb)).timeline.length,1);
  const {stats}=await (await query('desk',null,true)).json();
  assert.equal(stats.rescued,1);
  assert.equal(stats.rescuePct,50);
  const raw=Buffer.from(store.read.get('case:'+c.id).value).toString();
  assert.equal(raw.includes('send UPI link'),false);
  assert.equal(raw.includes(c.ticket),false);
});
