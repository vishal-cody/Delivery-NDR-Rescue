import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Desk} from '../src/agent.js';
import {Store} from '../src/store.js';
import {sample} from '../src/demo.js';
import {choices} from '../src/choices.js';
import {languages} from '../src/words.js';

const now=Date.parse('2026-12-26T08:00:00+05:30');
function setup(t,lang,reason='CUSTOMER_NOT_REACHABLE') {
  const store=new Store(),desk=new Desk(store,{now:()=>now});
  t.after(()=>store.db.close());
  const c=desk.ingest(sample(0,reason,lang,now));
  const quick=()=>choices(desk,c);
  return {c,desk,quick,tap:(i=0)=>desk.receive(c.id,quick().at(i).text,c.messages.length)};
}

test('date chips skip Sunday and all four language menus require consent through the same parser',async t=>{
  for (const lang of languages) {
    const {quick,tap,c}=setup(t,lang);
    assert.deepEqual(quick().filter(x=>x.label).map(x=>x.text),['2026-12-26','2026-12-28','2026-12-29']);
    await tap(1);await tap(2);
    assert.equal(c.operations.length,0);
    assert.equal(c.proposal?.payload.date,'2026-12-28');
    assert.equal(c.proposal?.payload.slot,'evening');
    await tap();
    assert.equal(c.outcome,'reattempt',lang);
    assert.equal(quick().length,0);
    assert.equal(c.lang,lang);
  }
});

test('quick replies honour brand rules, cancel a change and route a human request in each script',async t=>{
  for (const lang of languages) {
    const {quick,tap,c}=setup(t,lang,'COD_NOT_READY');
    await tap();
    assert.equal(c.proposal?.action,'prepaid',lang);
    await tap(1);
    assert.ok(!c.proposal);
    await tap(-1);
    assert.equal(c.state,'review',lang);
    assert.equal(c.operations.length,0);
    assert.deepEqual(quick(),[]);
    const r=setup(t,lang,'CUSTOMER_REFUSED');
    await r.tap();await r.tap();
    assert.equal(r.c.outcome,'rto',lang);
  }
  const {desk,c,quick}=setup(t,'en','COD_NOT_READY');
  await desk.setPolicy('demo',c.brand,{...desk.rules(c),actions:['reattempt']});
  assert.ok(quick().every(x=>!x.text.includes('UPI')));
});

test('a stale chat confirmation cannot accept a revised proposal, while stale STOP still wins',async t=>{
  const {desk,c}=setup(t,'en');
  await desk.receive(c.id,'Monday morning');
  const version=c.messages.length;
  await desk.receive(c.id,'Actually evening');
  await assert.rejects(()=>desk.receive(c.id,'Yes, confirm',version),e=>e.status===409);
  assert.equal(c.operations.length,0);
  assert.equal(c.proposal.payload.slot,'evening');
  await desk.receive(c.id,'STOP',version);
  assert.equal(c.operations.length,1);assert.equal(c.outcome,'opt_out');
});

test('every unknown-language choice opens in the selected language, without taking an action',async t=>{
  for (const lang of languages) {
    const {desk,c,quick,tap}=setup(t,'unknown');
    const index=desk.rules(c).languages.indexOf(lang);
    assert.equal(quick().length,4);
    await tap(index);
    assert.equal(c.lang,lang);assert.equal(c.operations.length,0);
  }
});
