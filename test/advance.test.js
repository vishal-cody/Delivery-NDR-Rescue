import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {Store} from '../src/store.js';
import {Desk} from '../src/agent.js';
import {sample} from '../src/demo.js';
import {checkout,adjudicate} from '../src/payments.js';
import {choices} from '../src/choices.js';
import {detail,report} from '../src/operations.js';
import {scenario} from '../src/scenarios.js';
import {Simulator} from '../src/tms.js';
import {PGlite} from '@electric-sql/pglite';
import {attachDatabase} from '../src/postgres.js';

const now=Date.parse('2026-12-22T05:00:00Z');
const tomorrow='2026-12-23';
function setup(t) {
  const store=new Store();t.after(()=>store.db.close());
  const desk=new Desk(store,{now:()=>now});
  let count=0;
  const make=(brand='Asha Studio',attempt=1,reason='CUSTOMER_NOT_REACHABLE',mode='COD',tenant='demo')=>
    desk.ingest({...sample(++count,reason,'en',now),brand,attempt_no:attempt,payment_mode:mode},tenant);
  const send=(c,msg)=>desk.receive(c.id,msg);
  const pay=(c,state,v=desk.payment(c).version)=>checkout(desk,c.id,state,v);
  return {desk,store,make,send,pay};
}
const blocked=(fn,status=409)=>assert.rejects(fn,e=>e.status===status);

test('all threshold and mode combinations honor attempt_no with unchanged transport defaults',async t=>{
  const {desk,make}=setup(t);
  const base=make('Wakefit');
  for (const mode of ['allow','recommend','mandatory']) {
    for (const threshold of [1,2,3]) {
      await desk.setPolicy('demo',base.brand,{...desk.rules(base),advance:{mode,threshold}});
      for (const attempt of [1,2,3]) {
        const c=make(base.brand,attempt),p=desk.payment(c);
        assert.equal(p.locked,mode==='mandatory'&&attempt>=threshold);
        assert.equal(p.recommended,mode==='recommend'&&attempt>=threshold);
        assert.equal(p.available,mode!=='allow'&&attempt>=threshold);
        assert.equal(choices(desk,c).some(x=>x.text===tomorrow),!p.locked);
      }
    }
  }
  assert.equal(desk.payment(make('Nila Home',1)).locked,false);
  assert.equal(desk.payment(make('Nila Home',2)).locked,true);
  assert.equal(desk.payment(make('Asha Studio',1,'CUSTOMER_NOT_REACHABLE','COD','external')).required,false);
  assert.equal(desk.payment(make('Asha Studio',3,'ADDRESS_ISSUE')).exception,'address');
  assert.equal(desk.payment(make('Asha Studio',3,'COD_NOT_READY','PREPAID')).locked,false);
  for (const advance of [{mode:'never'},{threshold:0},{threshold:'1'},{threshold:4},{force:true},{allowOverride:'true'},null]) {
    await blocked(()=>desk.setPolicy('demo',base.brand,{...desk.rules(base),advance}),422);
  }
  await blocked(()=>desk.setPolicy('demo',base.brand,{...desk.rules(base),actions:['reattempt']}),422);
});

test('mandatory gates cannot be bypassed by text, a forged commit, a stale yes or a keypad',async t=>{
  const {desk,make,send,pay}=setup(t);
  const c=make();
  const p={date:tomorrow,slot:'morning'};
  for (const line of ['tomorrow morning','yes','I will pay cash','UPI please','Yes']) await send(c,line);
  assert.ok(!c.proposal);assert.equal(c.operations.length,0);
  await desk.commit(c,{action:'reattempt',payload:p});
  assert.equal(c.operations.length,0);
  await blocked(()=>pay(c,'success'));
  const v=make();
  await desk.voice.simulate(v.id,'voice-demo');
  assert.ok(!v.voice.retry);
  assert.match(detail(v,now,desk).voice.prompt,/payment/);
  await desk.voice.simulate(v.id,'voice-key','1',1);
  assert.equal(v.state,'review');assert.equal(v.operations.length,0);
  const decline=make();await send(decline,'return the parcel');await send(decline,'yes');
  assert.equal(decline.outcome,'rto');
});

test('two clicks and a lost TMS reply after a failed payment still produce only one booking',async t=>{
  const {desk,make,send,pay,store}=setup(t);
  const c=make('Nila Home',2,'CUSTOMER_REFUSED');
  await send(c,scenario('mismatch').turn);
  assert.equal(c.analysis.cause,'change');assert.equal(c.analysis.intent,'receive');
  assert.equal(c.analysis.payment,'online');assert.ok(c.analysis.denies);
  assert.ok(c.analysis.mismatch);assert.equal(c.reason,'CUSTOMER_REFUSED');
  assert.deepEqual(c.preference,{date:tomorrow,slot:'evening'});
  const v=desk.payment(c).version;
  const races=await Promise.allSettled([pay(c,'start',v),pay(c,'start',v)]);
  assert.deepEqual(races.map(x=>x.status),['fulfilled','rejected']);
  assert.equal(c.pay.tries,1);await send(c,'haan');assert.ok(!c.proposal);
  const stale=desk.payment(c).version;
  await pay(c,'failed');await pay(c,'start');await blocked(()=>pay(c,'success',stale));
  assert.equal(c.pay.state,'pending');
  await pay(c,'success');await blocked(()=>pay(c,'success'));
  assert.equal(c.mode,'COD');assert.equal(c.operations.length,0);assert.equal(c.proposal.payload.slot,'evening');
  assert.deepEqual(c.pay.history.map(x=>x.state),['pending','failed','pending','success']);
  store.put('drop:'+c.awb,true);store.put('pause:'+c.awb,true);
  await send(c,'haan');assert.equal(c.state,'review');
  const firstKey=c.operations[0].key;
  await desk.reconcile(c.id);await Promise.all([send(c,'yes'),send(c,'yes')]);
  assert.deepEqual(c.operations.map(o=>[o.key,o.action,o.phase]),[[firstKey,'reattempt','verified']]);
  const result=desk.client('demo').snapshot(c.awb);
  assert.equal(result.timeline.length,1);assert.ok(!result.payment_mode);
  const metrics=report([c],now,desk);
  assert.equal(metrics.funnel.failed,1);assert.equal(metrics.funnel.paid,1);
  assert.equal(metrics.funnel.booked,1);assert.equal(metrics.funnel.retried,1);
  assert.equal(metrics.brands[c.brand].repeat,1);assert.equal(metrics.suspect,1);
  assert.equal(metrics.verified,1);assert.deepEqual(metrics.freight,{eligible:1,min:150,max:200});
});

test('a voluntary checkout temporarily locks COD and a revised preference needs fresh consent',async t=>{
  const {desk,make,send,pay}=setup(t);
  const c=make('Kaveri Goods');
  assert.ok(desk.payment(c).recommended&&!desk.payment(c).locked);
  await send(c,'tomorrow morning');
  const old=c.messages.length;
  await pay(c,'start');
  assert.equal(c.proposal,null);assert.ok(desk.payment(c).locked);
  await blocked(()=>desk.receive(c.id,'yes',old));
  await send(c,'tomorrow evening');assert.equal(c.operations.length,0);
  await pay(c,'success');assert.equal(c.proposal.payload.slot,'evening');
  assert.equal(c.operations.length,0);
  await send(c,'tomorrow afternoon');await send(c,'yes');
  assert.equal(c.operations[0].payload.slot,'afternoon');
  const d=make('Kaveri Goods');await pay(d,'start');await pay(d,'cancelled');
  assert.ok(!desk.payment(d).locked);
  await send(d,'tomorrow morning');await send(d,'yes');assert.equal(d.outcome,'reattempt');
});

test('takeover gates decisions, requires evidence, preserves the report and scopes COD exceptions to a policy version',async t=>{
  const {desk,make,send}=setup(t);
  const c=make('Asha Studio',1,'CUSTOMER_REFUSED');
  await send(c,scenario('courier').turn);
  assert.ok(desk.payment(c).locked);assert.ok(!c.finding);
  const verify=(owner='Alice',reason='Dispatch reviewed the route scan',authorized=true)=>
    adjudicate(desk,c.id,owner,'courier',reason,authorized);
  await blocked(()=>verify(),403);
  await desk.ops(c.id,'take','Alice');
  await blocked(()=>verify('Bob'),403);await blocked(()=>verify('Alice',undefined,false),403);
  await blocked(()=>verify('Alice','short'),422);
  await blocked(()=>verify('Alice','Call back 8888888888'),422);
  await verify();await blocked(()=>verify());
  assert.equal(desk.payment(c).exception,'courier');assert.ok(!desk.payment(c).locked);
  assert.equal(c.reason,'CUSTOMER_REFUSED');assert.equal(c.decisions.length,1);
  assert.ok(!JSON.stringify(c.events).includes('route scan'));
  await desk.ops(c.id,'resume','Alice');
  await send(c,'tomorrow morning');await send(c,'yes');assert.equal(c.outcome,'reattempt');
  const d=make();await desk.ops(d.id,'take','Alice');
  await adjudicate(desk,d.id,'Alice','override','Supervisor approved this exception',true);
  assert.equal(desk.payment(d).exception,'override');
  await desk.ops(d.id,'resume','Alice');await send(d,'tomorrow morning');
  assert.ok(d.proposal);
  await desk.setPolicy('demo',d.brand,{...desk.rules(d),tone:'concise'});
  assert.ok(!d.proposal);assert.ok(desk.payment(d).locked);
  await send(d,'yes');assert.equal(d.operations.length,0);
});
test('STOP, takeover, abuse and return invalidate any pending checkout or cached receipt',async t=>{
  const {desk,make,pay,send}=setup(t);
  for (const command of ['STOP','take','idiot','return the parcel']) {
    const c=make();await pay(c,'start');
    const v=desk.payment(c).version;
    if (command==='take') await desk.ops(c.id,'take','Ops'); else await send(c,command);
    assert.equal(c.pay.state,'cancelled');await blocked(()=>pay(c,'success',v));
    assert.equal(c.operations.filter(o=>o.action!=='opt_out').length,0);
    if (command==='STOP') assert.deepEqual(await send(c,'tomorrow morning'),[]);
  }
});

test('the original receipt is checked before replay under a new mandatory rule',async t=>{
  const {desk,make,send,store}=setup(t);
  const one=make('Mango Market'),two=make('Mango Market'),voice=make('Mango Market');
  await desk.voice.simulate(voice.id,'voice-demo');await desk.voice.simulate(voice.id,'voice-key','2',1);
  const transport=desk.client('demo'),original=transport.write.bind(transport);
  let writes=0;
  transport.write=async(...args)=>{writes++;if (args[0]===two.awb) throw new Error();return original(...args);};
  store.put('pause:'+one.awb,true);
  for (const c of [one,two]) {await send(c,'tomorrow morning');await send(c,'yes');assert.equal(c.state,'review');}
  await desk.setPolicy('demo',one.brand,{...desk.rules(one),advance:{mode:'mandatory',threshold:1}});
  assert.equal(voice.voice.stage,'ended');
  await blocked(()=>desk.voice.simulate(voice.id,'voice-key','1',2));
  await desk.reconcile(one.id);await desk.reconcile(two.id);
  assert.equal(writes,2);assert.equal(one.state,'resolved');assert.equal(two.state,'review');
  assert.equal(transport.snapshot(two.awb).timeline.length,0);
});

test('a real transport tenant rejects simulated payments and still uses the original prepaid journal',async t=>{
  const {desk,make,pay,send,store}=setup(t);
  const tenant=desk.scope('test-fixture');desk.clients.set(tenant,new Simulator(store));
  const c=make('Asha Studio',2,'COD_NOT_READY','COD',tenant);
  await desk.setPolicy(tenant,c.brand,{...desk.rules(c),advance:{mode:'mandatory',threshold:1}});
  c.pay={state:'success'};
  assert.ok(desk.payment(c).locked);assert.ok(!desk.payment(c).available);
  await blocked(()=>pay(c,'start'),403);
  await send(c,'tomorrow evening');await send(c,'yes');assert.equal(c.operations.length,0);
  await send(c,'UPI link please');assert.equal(c.proposal.action,'prepaid');
  await send(c,'yes');await send(c,'tomorrow evening');await send(c,'yes');
  assert.deepEqual(c.operations.map(o=>o.action),['prepaid']);
  const pending=make('Asha Studio',1,'COD_NOT_READY','PREPAID_PENDING',tenant);
  assert.ok(desk.payment(pending).locked);
});

test('encrypted PostgreSQL restart keeps the payment ledger, thresholds and unconfirmed preference',async t=>{
  const db=new PGlite();t.after(()=>db.close());
  const key=randomBytes(32),vault=await attachDatabase(db,key);t.after(()=>vault.db.close());
  const d=new Desk(vault,{now:()=>now});
  const c=d.ingest({...sample(22,'CUSTOMER_NOT_REACHABLE','en',now),attempt_no:3});
  await d.setPolicy('demo',c.brand,{...d.rules(c),advance:{mode:'mandatory',threshold:3}});
  await d.receive(c.id,'tomorrow evening');await checkout(d,c.id,'start',d.payment(c).version);
  const second=await attachDatabase(db,key);t.after(()=>second.db.close());
  const restored=new Desk(second,{now:()=>now}),row=restored.get(c.id);
  assert.equal(restored.payment(row).threshold,3);assert.equal(row.pay.state,'pending');
  await checkout(restored,c.id,'success',restored.payment(row).version);
  assert.equal(row.proposal.payload.slot,'evening');assert.equal(row.operations.length,0);
  await restored.receive(c.id,'yes');assert.equal(row.operations.length,1);
  const {rows}=await db.query('SELECT body FROM relay_vault');
  for (const {body} of rows) assert.ok(!Buffer.from(body).toString().includes('Demo payment'));
});
