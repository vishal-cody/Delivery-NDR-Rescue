import {voiceView} from './voice.js';
const minute=60000;
const good=new Set(['reattempt','address_update','prepaid']);
const money=name=>Math.max(0,Number(process.env[name]||0)||0);
const contact=c=>c.messages.find(m=>m.sender!=='customer');

// Priority is deliberately explainable. Never infer dispatch cutoffs or
// calculate a fabricated probability of delivery from this failure-only pack.
export function triage(c,now) {
  const pending=c.operations.some(op=>op.phase!=='verified');
  const done=['closed','resolved','stopped'].includes(c.state);
  const delay=contact(c)?.at-c.failed;
  const reach=Number.isFinite(delay) && delay>=0?delay:null;
  const due=c.created+120*minute;
  let priority=1,why='Awaiting reply';
  if (pending) {priority=4;why=c.state==='stopped'?'Verify opt-out only':'Check TMS write';}
  else if (done) {priority=0;why=c.state==='stopped'?'Contact blocked':'Complete';}
  else if (c.disputed) {priority=4;why='Customer disputed booking';}
  else if (c.state==='human') {priority=3;why='Owned by desk';}
  else if (c.state==='review') {priority=3;why=c.reviewReason||'Desk requested';}
  else if (c.state==='syncing') {priority=2;why='Verifying write';}
  else if (c.dispatchAt && c.dispatchAt-now<=30*minute) {priority=3;why='Dispatch approaching';}
  else if (now>=due) {priority=3;why='Open over two hours';}
  else if (c.voice?.stage==='confirm') {priority=2;why='Awaiting voice confirmation';}
  else if (c.attempt>1 && c.replied) {priority=3;why='Repeat attempt · replied';}
  else if (c.state==='confirm') {priority=2;why='Awaiting confirmation';}
  else if (c.replied) {priority=2;why='Customer replied';}
  else if (c.attempt>1) {priority=2;why='Repeat attempt';}
  return {priority,why,reach,due:done?null:due,dispatchAt:c.dispatchAt||null};
}

export function summary(c,now) {
  const {id,awb,brand,city,lang,state,reason,updated,outcome,owner,attempt}=c;
  const sync=c.operations.some(o=>o.phase!=='verified');
  return {id,awb,brand,city,lang,state,reason,updated,outcome,owner,attempt,sync,...triage(c,now)};
}

function receipt({key,action,phase,receipt,payload,created,checked,retries=0}) {
  return {key:key.slice(0,10),action,phase,receipt,created,checked,retries,
    slot:payload.slot,date:payload.date};
}
export function audit(cases) {
  return cases.flatMap(c=>c.operations.map(o=>({id:c.id,awb:c.awb,brand:c.brand,...receipt(o)})))
    .sort((a,b)=>Number(a.phase==='verified')-Number(b.phase==='verified')||b.created-a.created);
}
export function detail(c,now) {
  const {ticket,ndr,events,amount,mode,created,failed,proposal,messages,reviewReason}=c;
  return {...summary(c,now),ticket,ndr,events,amount,mode,created,failed,proposal,messages,reviewReason,
    disputed:!!c.disputed,inspection:c.inspection,
    voice:voiceView(c),mayCall:c.state==='waiting'&&!c.replied&&!c.reminded&&!c.voice,
    operations:c.operations.map(receipt)};
}

export function report(cases,now) {
  const s={total:cases.length,contacted:0,eligible:0,replied:0,rescued:0,returned:0,within:0,
    pending:0,sent:0,taken:0,review:0,overdue:0,blocked:0,modelCalls:0,voiceCalls:0,
    disputes:0,disputedRescues:0,languages:{},reasons:{},handoffs:{}};
  const times=[];
  for (const c of cases) {
    const first=contact(c),t=triage(c,now);
    if (c.state==='stopped') s.blocked++;
    if (first || c.state!=='stopped') s.eligible++;
    if (first) {
      s.contacted++;
      if (t.reach!==null && t.reach<=30*minute) s.within++;
    }
    if (c.replied) s.replied++;
    s.sent+=c.messages.filter(m=>m.sender!=='customer').length;
    s.modelCalls+=c.modelCalls||0;
    if (c.voice?.started && c.voice?.mode==='live') s.voiceCalls++;
    if (c.events.some(e=>e.label.startsWith('Human takeover'))) s.taken++;
    if (c.resolved) times.push(c.resolved-c.created);
    if (c.disputed) s.disputes++;
    if (t.due && t.due<=now) s.overdue++;
    if (c.state==='review') s.review++;
    if (c.reviewReason) s.handoffs[c.reviewReason]=(s.handoffs[c.reviewReason]||0)+1;
    const rescued=c.operations.some(o=>good.has(o.action) && o.phase==='verified');
    if (rescued) s.rescued++;
    if (rescued && c.disputed) s.disputedRescues++;
    if (c.operations.some(o=>o.action==='rto' && o.phase==='verified')) s.returned++;
    if (c.operations.some(o=>o.phase!=='verified')) s.pending++;
    for (const [bucket,k] of [[s.languages,c.lang],[s.reasons,c.reason]]) {
      const stat=bucket[k]??={total:0,replied:0,rescued:0,desk:0};
      stat.total++;
      stat.replied+=Number(!!c.replied);
      stat.rescued+=Number(rescued);
      stat.desk+=Number(!!c.reviewReason);
    }
  }
  times.sort((a,b)=>a-b);
  const mid=times.length/2;
  const median=times.length?(times[Math.ceil(mid)-1]+times[Math.floor(mid)])/2:null;
  const p90=times.length?times[Math.ceil(0.9*times.length)-1]:null;
  const rates={message:money('MESSAGE_INR'),desk:money('TAKEOVER_INR'),fixed:money('FIXED_INR'),
    model:money('MODEL_INR'),voice:money('VOICE_INR')};
  const totalCost=rates.message*s.sent+rates.desk*s.taken+rates.fixed+rates.model*s.modelCalls+rates.voice*s.voiceCalls;
  return {...s,resolved:times.length,median,p90,rates,
    rescuePct:s.contacted?100*s.rescued/s.contacted:0,cost:s.rescued && totalCost?totalCost/s.rescued:null};
}
