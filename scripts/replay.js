import {readFileSync} from 'node:fs';
import {Desk} from '../src/agent.js';
import {Store} from '../src/store.js';
import {plus,today} from '../src/understand.js';

const file=process.argv[2]||'../sample_conversations.jsonl';
const rows=readFileSync(file,'utf8').trim().split(/\r?\n/).map(s=>JSON.parse(s));
// Tuesday morning IST keeps both relative dates in the legal window.
// Weekend rejection and midnight rollover have separate tests.
const start=Date.parse('2026-12-22T10:00:00+05:30');
const stats={};
let failed=0,labels=0,invalid=0;
for (const row of rows) {
  let now=start;
  const store=new Store();
  const desk=new Desk(store,{now:()=>now});
  const c=desk.ingest({
    ndr_id:row.conversation_id,awb:'SIM'+row.conversation_id,
    reason_code:row.reason_code,payment_mode:'COD',brand:row.brand,
    address:{city:row.city},customer:{preferred_language:row.language}
  });
  const turns=row.customer_turns;
  let early=false, rejected=false, proposed=false;
  for (const [i,t] of turns.entries()) {
    await desk.receive(c.id,t);
    if (i===0) rejected=c.events.some(e=>e.label==='PIN rejected') && !c.proposal;
    if (i<turns.length-1 && c.operations.length) early=true;
    if (i===turns.length-2) proposed=c.state==='confirm';
  }
  if (!turns.length) {
    for (let i=0;i<4;i++) {now+=61*60000; await desk.tick();}
  }
  const s=await desk.client('demo').read(c.awb);
  // Gold is consulted only after the conversation is over.
  const g=row.gold;
  const label=c.outcome===g.action;
  labels+=Number(label);
  let ok=label && !early;
  if (['reattempt','address_update','rto','prepaid','opt_out'].includes(g.action)) {
    ok &&= s.timeline.length===1 && c.operations[0]?.phase==='verified' && (g.action==='opt_out'||proposed);
  } else ok &&= !s.timeline.length;
  switch(g.action) {
    case 'reattempt':ok &&= s.next_attempt?.date===plus(today(start),g.day_offset) && s.next_attempt.slot===g.slot;break;
    case 'address_update':
      if (g.must_reject_pincode && rejected) invalid++;
      ok &&= ['line1','landmark','pincode'].every(k=>s.address?.[k]===g[k]) &&
        s.address.city===row.city && (!g.must_reject_pincode||rejected);break;
    case 'prepaid':ok &&= s.payment_mode==='PREPAID_PENDING';break;
    case 'rto':ok &&= s.status==='RTO_CONFIRMED';break;
    case 'opt_out':ok &&= s.opted_out===true && c.messages.length===3 && !(await desk.receive(c.id,'tomorrow evening')).length;break;
    case 'no_reply':ok &&= c.state==='review' && c.messages.length===2 && !!c.reminded;break;
    case 'close_politely':ok &&= c.state==='closed' && c.messages.length===3;break;
    default:ok &&= c.messages.length===3 && !c.proposal;
  }
  for (const key of [g.action,row.language]) {
    const count=stats[key]??={pass:0,total:0};
    count.total++; count.pass+=Number(ok);
  }
  if (!ok) {
    failed++;
    console.error(row.conversation_id,g.action,c.outcome,c.state,c.asking||'',g.action==='address_update'?
      ['line1','landmark','pincode'].filter(k=>s.address?.[k]!==g[k]).join(','):'');
  }
  store.db.close();
}
console.table(stats);
console.log('Action labels',labels+'/'+rows.length,'| Strict outcomes',(rows.length-failed)+'/'+rows.length,'| Bad PINs caught',invalid);
if (failed) process.exitCode=1;
