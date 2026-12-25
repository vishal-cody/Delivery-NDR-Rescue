import {Desk} from '../agent.js';
import {Store} from '../store.js';
import {plus,today} from '../understand.js';
import {say} from '../words.js';

const normal=Date.parse('2026-12-22T10:00:00+05:30'); // Tuesday
const saturday=Date.parse('2026-12-26T10:00:00+05:30');
const actions=new Set(['reattempt','address_update','prepaid','rto','opt_out']);

export function parsePack(lines) {
  return lines.trim().split(/\r?\n/).map(line=>JSON.parse(line));
}

async function play(row,i) {
  const start=performance.now();
  const flags=row.flags||{}, turns=row.customer_turns;
  const anchor=flags.saturday?saturday:normal;
  let now=anchor;
  const store=new Store();
  try {
    const desk=new Desk(store,{now:()=>now});
    const c=desk.ingest({
      ndr_id:'NDR'+i,awb:'SIM'+i,reason_code:row.reason_code,payment_mode:'COD',
      brand:row.brand,address:{city:row.city},customer:{preferred_language:row.language}
    });
    const sim=desk.client('demo');
    const read=sim.read.bind(sim);
    if (flags.take) await desk.ops(c.id,'take','Lab');
    if (flags.drop) store.put('drop:'+c.awb,true);
    if (flags.mismatch) sim.read=async awb=>({...await read(awb),status:'NDR'});
    let early=false,rejected=false,proposed=false;
    for (const [index,turn] of turns.entries()) {
      const send=()=>desk.receive(c.id,turn);
      if (flags.duplicate && index===turns.length-1) await Promise.all([send(),send()]);
      else await send();
      if (index===0) rejected=c.events.some(e=>e.label==='PIN rejected') && !c.proposal;
      if (index<turns.length-1 && c.operations.length) early=true;
      if (index===turns.length-2) proposed=c.state==='confirm';
    }
    if (!turns.length) for (let j=0;j<4;j++) { now+=61*60000; await desk.tick(); }
    // Only grade once the conversation and simulated TMS work have finished.
    const saved=await read(c.awb);
    const g=row.gold, expected=g.action;
    const actual=c.operations[0]?.phase==='unverified'?'unverified':
      expected==='no_write'&&!c.operations.length&&!c.proposal?'no_write':c.outcome||c.state;
    const checks=[];
    const check=(pass,why)=>{if (!pass) checks.push(why);};
    const outbound=c.messages.filter(m=>m.sender!=='customer');
    const last=outbound.at(-1)?.text;
    check(actual===expected,'Outcome mismatch');
    check(!early,'Write before confirmation');
    const writes=actions.has(expected)||flags.mismatch?1:0;
    check(saved.timeline.length===writes,'Wrong number of TMS events');
    if (actions.has(expected)) {
      check(c.operations.length===1 && c.operations[0]?.phase==='verified','Missing verified operation');
      check(expected==='opt_out'||proposed,'Confirmation missing');
    }
    if (flags.drop) check(c.events.some(e=>e.label.includes('Simulated response lost')),'Lost response not exercised');
    if (flags.calendar) check(c.events.some(e=>e.label==='Date outside delivery calendar'),'Calendar check missing');
    switch(expected) {
      case 'reattempt':
        check(saved.next_attempt?.date===plus(today(anchor),g.day_offset),'Incorrect date');
        check(saved.next_attempt?.slot===g.slot,'Incorrect slot');break;
      case 'address_update':
        for (const k of ['line1','landmark','pincode']) check(saved.address?.[k]===g[k],'Incorrect '+k);
        check(saved.address?.city===row.city,'Incorrect city');
        check(!g.must_reject_pincode||rejected,'Bad PIN accepted');break;
      case 'prepaid': check(saved.payment_mode==='PREPAID_PENDING','Payment state');break;
      case 'rto': check(saved.status==='RTO_CONFIRMED','Return state');break;
      case 'opt_out':
        check(saved.opted_out && outbound.length===2 && last===say(c,'stop'),'Opt-out not acknowledged exactly once');
        check(!(await desk.receive(c.id,'tomorrow evening')).length,'Post-STOP contact');break;
      case 'no_reply':
        check(c.state==='review' && outbound.length===2 && !!c.reminded && last===say(c,'reminder'),'Reminder or escalation');break;
      case 'close_politely':check(c.state==='closed' && outbound.length===2 && last===say(c,'abuse'),'Polite closure');break;
      case 'no_promise':case 'redirect':
        check(outbound.length===2 && !c.proposal && last===say(c,expected==='no_promise'?'policy':'redirect'),'Response policy');break;
      case 'human':check(outbound.length===1,'Agent spoke during takeover');break;
      case 'unverified':check(!c.resolved && c.state==='review' && last===say(c,'uncertain'),'False success');break;
    }
    return {id:row.conversation_id,title:row.title||row.reason_code,language:row.language,
      actual,expected,writes:saved.timeline.length,checks,rejected:!!g.must_reject_pincode && rejected,
      needsRejection:!!g.must_reject_pincode,ms:Math.round((performance.now()-start)*10)/10};
  } finally {store.db.close();}
}

export async function replay(rows) {
  const start=performance.now();
  const byLanguage={},byAction={},results=[];
  let rejected=0,badPins=0,writes=0,matched=0,passed=0;
  for (const [i,row] of rows.entries()) {
    const item=await play(row,i);
    results.push(item);
    const ok=item.checks.length===0;
    matched+=Number(item.actual===item.expected); passed+=Number(ok);
    rejected+=Number(item.rejected); badPins+=Number(item.needsRejection); writes+=item.writes;
    for (const [stats,key] of [[byLanguage,item.language],[byAction,item.expected]]) {
      const count=stats[key]??={passed:0,total:0};
      count.total++;count.passed+=Number(ok);
    }
  }
  return {total:results.length,passed,matched,writes,rejected,badPins,byLanguage,byAction,results,
    ms:Math.round(performance.now()-start),at:Date.now()};
}
