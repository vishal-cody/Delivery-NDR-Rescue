import {voiceView} from './voice.js';
import {copilot} from './copilot.js';
import {choices} from './choices.js';
import {canDemonstrate} from './assist.js';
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
  else if (c.state!=='stopped'&&c.analysis?.mismatch&&!c.finding) {priority=4;why='Review courier report';}
  else if (done) {priority=0;why=c.state==='stopped'?'Contact blocked':'Complete';}
  else if (c.disputed) {priority=4;why='Customer disputed booking';}
  else if (c.state==='human') {priority=3;why='Owned by desk';}
  else if (c.state==='review') {priority=3;why=c.reviewReason||'Desk requested';}
  else if (c.state==='syncing') {priority=2;why='Verifying write';}
  else if (c.dispatchAt && c.dispatchAt-now<=30*minute) {priority=3;why='Dispatch approaching';}
  else if (now>=due) {priority=3;why='Open over two hours';}
  else if (c.voice?.stage==='offered') {priority=2;why='Browser reminder waiting';}
  else if (c.voice?.stage==='confirm') {priority=2;why='Awaiting voice confirmation';}
  else if (c.attempt>1 && c.replied) {priority=3;why='Repeat attempt · replied';}
  else if (c.state==='confirm') {priority=2;why='Awaiting confirmation';}
  else if (c.replied) {priority=2;why='Customer replied';}
  else if (c.attempt>1) {priority=2;why='Repeat attempt';}
  return {priority,why,reach,due:done?null:due,dispatchAt:c.dispatchAt||null};
}

export function summary(c,now,desk) {
  const {id,awb,brand,city,lang,state,reason,updated,outcome,owner,attempt}=c;
  const sync=c.operations.some(o=>o.phase!=='verified');
  const payment=desk?.payment(c),brief=copilot(c,payment,now);
  const open=!['closed','resolved','stopped'].includes(state);
  return {id,awb,brand,city,lang,state,reason,updated,outcome,owner,attempt,sync,...triage(c,now),
    suspect:brief.suspect,risk:brief.risk,required:!!payment?.required,locked:open&&!!payment?.locked,
    paidDemo:payment?.demo&&payment.paid};
}

function receipt({key,action,phase,receipt,payload,created,checked,retries=0,assisted}) {
  return {key:key.slice(0,10),action,phase,receipt,created,checked,retries,assisted,
    slot:payload.slot,date:payload.date};
}
export function audit(cases) {
  return cases.flatMap(c=>c.operations.map(o=>({id:c.id,awb:c.awb,brand:c.brand,...receipt(o)})))
    .sort((a,b)=>Number(a.phase==='verified')-Number(b.phase==='verified')||b.created-a.created);
}
export function detail(c,now,desk) {
  const {ticket,ndr,events,amount,mode,created,failed,proposal,messages,reviewReason}=c;
  const pay=desk?.payment(c);
  const ready=desk?.providers&&(!desk.preview||desk.providers.preview);
  return {...summary(c,now,desk),ticket,ndr,events,amount,mode,created,failed,proposal,messages,reviewReason,
    payment:pay&&{...pay,history:c.pay?.history||[]},decisions:c.decisions||[],
    scenario:c.scenario,choices:desk?choices(desk,c):[],copilot:copilot(c,pay,now),
    modelStatus:c.modelStatus,canSuggest:desk&&canDemonstrate(desk,c),
    maySpeak:!!(ready&&desk.providers.enabled&&(!desk.preview||c.scenario==='voice')),
    disputed:!!c.disputed,inspection:c.inspection,
    voice:voiceView(c),mayCall:c.state==='waiting'&&!c.replied&&!c.reminded&&!c.voice&&!desk?.voice.calls.active(c),
    mayTalk:desk?.voice.calls.available(c),talking:desk?.voice.calls.active(c),
    privateText:!!c.asking||c.proposal?.action==='address_update'||!c.replied&&c.reason==='ADDRESS_ISSUE',
    operations:c.operations.map(receipt)};
}

export function report(cases,now,desk) {
  const funnel={required:0,recommended:0,started:0,pending:0,failed:0,cancelled:0,retried:0,paid:0,booked:0,
    locked:0,unlocked:0,overrides:0};
  const usage={tokens:0,input:0,modelHits:0,assisted:0,speechCalls:0,characters:0,speechHits:0,credits:0};
  const brands=Object.create(null);
  const s={total:cases.length,contacted:0,eligible:0,replied:0,rescued:0,returned:0,within:0,
    repeats:0,flagged:0,suspect:0,needsReview:0,funnel,usage,brands,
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
    const pay=desk?.payment(c);
    const info=copilot(c,pay,now);
    const brand=brands[c.brand]??={total:0,rescued:0,repeat:0,locked:0,suspect:0,paid:0};
    brand.total++;
    if (rescued&&!c.disputed) brand.rescued++;
    if (c.attempt>1) {s.repeats++;brand.repeat++;}
    if (info.mismatch) s.flagged++;
    if (info.suspect) {s.suspect++;brand.suspect++;}
    if (info.review) s.needsReview++;
    if (pay?.required) funnel.required++;
    if (pay?.recommended) funnel.recommended++;
    if (pay?.exception==='override') funnel.overrides++;
    if (!['resolved','closed','stopped','syncing'].includes(c.state)&&!c.operations.length&&desk?.rules(c).actions.includes('reattempt')) {
      if (pay.locked) {funnel.locked++;brand.locked++;}
      else funnel.unlocked++;
    }
    if (pay?.demo&&c.pay?.tries) {
      funnel.started++;
      if (pay.pending) funnel.pending++;
      if (c.pay.tries>1) funnel.retried++;
      for (const state of ['failed','cancelled']) if (c.pay.history.some(e=>e.state===state)) funnel[state]++;
      if (pay.paid) {
        funnel.paid++;brand.paid++;
        if (c.operations.some(o=>o.phase==='verified'&&o.action==='reattempt')&&!c.disputed) funnel.booked++;
      }
    }
    usage.tokens+=c.modelTokens||0;usage.input+=c.inputTokens||0;usage.modelHits+=c.modelHits||0;
    usage.speechCalls+=c.speechCalls||0;usage.speechHits+=c.speechHits||0;
    usage.characters+=c.speechChars||0;usage.credits+=c.speechCredits||0;
    if (!c.disputed&&c.operations.some(o=>o.assisted&&o.phase==='verified')) usage.assisted++;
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
    model:money('MODEL_INR'),voice:money('VOICE_INR'),speech:money('SPEECH_PER_1K_INR'),
    input:money('MODEL_INPUT_PER_MILLION_INR'),output:money('MODEL_OUTPUT_PER_MILLION_INR')};
  const modelCost=rates.input||rates.output?
    (rates.input*usage.input+rates.output*(usage.tokens-usage.input))/1e6:rates.model*s.modelCalls;
  const totalCost=rates.message*s.sent+rates.desk*s.taken+rates.fixed+modelCost+
    rates.voice*s.voiceCalls+rates.speech*usage.characters/1000;
  const verified=s.rescued-s.disputedRescues;
  const atRisk=cases.filter(c=>!c.disputed&&c.operations.some(o=>['reattempt','address_update'].includes(o.action)&&o.phase==='verified')).length;
  return {...s,resolved:times.length,median,p90,rates,verified,totalCost,
    freight:{eligible:atRisk,min:atRisk*150,max:atRisk*200},
    rescuePct:s.contacted?100*s.rescued/s.contacted:0,cost:verified&&totalCost?totalCost/verified:null};
}
