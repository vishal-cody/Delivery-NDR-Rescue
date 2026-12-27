import {Failure} from './tms.js';
import {dates} from './understand.js';
import {say} from './words.js';

export const defaults=Object.freeze({mode:'allow',threshold:1,addressExempt:false,courierExempt:false,allowOverride:false});

export function validateAdvance(value) {
  if (!value || typeof value!=='object'||Array.isArray(value)||
      Object.keys(value).some(k=>!Object.hasOwn(defaults,k))) throw new Failure(422);
  const result={...defaults,...value};
  if (!['allow','recommend','mandatory'].includes(result.mode)||
      ![1,2,3].includes(result.threshold)||
      ['addressExempt','courierExempt','allowOverride'].some(k=>typeof result[k]!=='boolean')) throw new Failure(422);
  return result;
}

// No simulated status is ever interpreted as evidence on a transport tenant.
export function paymentState(c,rule) {
  const p=rule.advance||defaults, demo=c.tenant==='demo'&&!c.evalOpened;
  const local=demo?c.pay:undefined;
  const state=local?.state||'idle';
  const paid=demo?state==='success':c.mode==='PREPAID';
  const applies=p.mode!=='allow' && ['COD','PREPAID_PENDING'].includes(c.mode) && c.attempt>=p.threshold;
  const exception=!applies?null:
    p.addressExempt&&c.reason==='ADDRESS_ISSUE'?'address':
    p.courierExempt&&c.finding?.decision==='courier'?'courier':
    p.allowOverride&&c.exception?.policy===rule.version?'override':null;
  const required=applies&&!exception&&p.mode==='mandatory';
  const recommended=applies&&!exception&&p.mode==='recommend';
  const pending=demo?state==='pending':c.mode==='PREPAID_PENDING';
  const locked=!paid && (required||pending);
  const available=demo && !paid && c.mode==='COD' && rule.actions.includes('prepaid') &&
    (required||recommended||pending||!!local?.tries||!!c.scenario&&c.analysis?.payment==='online') && !c.operations.length &&
    ['active','confirm','waiting'].includes(c.state) && !['menu','confirm'].includes(c.voice?.stage)&&
    !c.asking&&!['address_update','rto'].includes(c.proposal?.action);
  return {mode:p.mode,threshold:p.threshold,required,recommended,exception,locked,pending,paid,available,state,
    demo,amount:c.amount,brand:c.brand,version:[rule.version,local?.version||0,c.messages.length].join('.'),
    payable:rule.actions.includes('prepaid'),canOverride:required&&locked&&p.allowOverride,
    canVerify:applies&&p.courierExempt&&!c.finding};
}

export function checkoutLine(c,p) {
  if (!p.locked&&!p.recommended&&!p.available||p.paid) return '';
  if (!p.payable) return say(c,'handoff');
  if (p.demo) return say(c,p.pending?'demoPending':p.locked?'demoRequired':'demoOptional');
  return say(c,p.pending?'realPending':p.locked?'realRequired':'realOptional');
}

function record(desk,c,state) {
  const pay=c.pay??={version:0,history:[]};
  pay.version++;pay.state=state;
  if (state==='pending') pay.tries=(pay.tries||0)+1;
  pay.history.push({state,at:desk.now(),try:pay.tries});
  desk.log(c,'Demo payment · '+state+' · attempt '+pay.tries);
}

export function cancelPending(desk,c) {
  if (c.tenant==='demo' && c.pay?.state==='pending') record(desk,c,'cancelled');
}

export function capturePreference(c,date,slot) {
  if (!date && !slot) return;
  const old=c.preference||{};
  c.preference={date:date||old.date,slot:slot||old.slot};
}

export function continueBooking(desk,c) {
  const p=desk.payment(c);
  if (p.locked) return desk.send(c,checkoutLine(c,p));
  const {date,slot}=c.preference||{};
  c.draft={};c.asking=null;
  if (date && !dates(desk.now()).includes(date)) {
    c.preference=null;
    return desk.invalidDate(c);
  }
  if (!desk.rules(c).actions.includes('reattempt')) return desk.handoff(c,'Reattempt requires desk approval');
  if (date||slot) c.draft={date,slot};
  if (date && slot) return desk.propose(c,'reattempt',{date,slot,note:'Customer confirmed in Dellivery chat'});
  desk.send(c,say(c,date?'slots':slot?'day':'when'));
}

// This ledger is part of the encrypted case, never the TMS operation journal.
// The ticket/room check happens before entering the per-contact queue.
export function checkout(desk,id,action,version) {
  return desk.serial(id,c=>applyCheckout(desk,c,action,version));
}

// The chat and browser call adapters both hold the case's contact lock.
export function applyCheckout(desk,c,action,version) {
    if (c.tenant!=='demo'||c.evalOpened) throw new Failure(403);
    const p=desk.payment(c);
    if (!p.available||desk.stopped(c)||p.version!==version||!desk.rules(c).languages.includes(c.lang))
      throw new Failure(409);
    if (action==='start'&&!p.pending) {
      if (c.proposal && !['reattempt','prepaid'].includes(c.proposal.action)) throw new Failure(409);
      if (c.proposal?.action==='reattempt')
        capturePreference(c,c.proposal.payload.date,c.proposal.payload.slot);
      else capturePreference(c,c.draft.date,c.draft.slot);
      if ((c.pay?.tries||0)>=15) throw new Failure(429);
      c.proposal=null;c.draft={};c.state='active';c.replied=true;
      record(desk,c,'pending');
      desk.send(c,say(c,'demoPending'));return;
    }
    if (!p.pending || !['success','failed','cancelled'].includes(action)) throw new Failure(409);
    record(desk,c,action);
    c.proposal=null;c.state='active';
    desk.send(c,say(c,{success:'demoPaid',failed:'demoFailed',cancelled:'demoCancelled'}[action]));
    if (action==='success') return continueBooking(desk,c);
    if (!desk.payment(c).locked) desk.send(c,say(c,'when'));
}

export function adjudicate(desk,id,owner,decision,reason,authorized) {
  return desk.serial(id,c=>{
    if (!authorized || desk.stopped(c)||c.state!=='human'||c.owner!==owner) throw new Failure(403);
    if (typeof reason!=='string'||reason.trim().length<12||reason.length>220||
        /[\r\n@<>]|\d{5}|https?:|www\./i.test(reason)) throw new Failure(422);
    const p=desk.payment(c),rule=desk.rules(c);
    const entry={at:desk.now(),owner,reason:reason.trim(),decision,policy:rule.version};
    if (decision==='override'&&p.canOverride&&!c.operations.length) {
      c.exception=entry;desk.log(c,'Authorised COD exception recorded');
    } else if ((decision==='courier'||decision==='cleared') && !c.finding &&
               (c.analysis?.mismatch||p.canVerify)) {
      c.finding=entry;
      desk.log(c,decision==='courier'?'Desk verified a courier-side issue':'Desk cleared the discrepancy');
    } else throw new Failure(409);
    (c.decisions??=[]).push(entry);
    if (p.pending && demoExemption(desk,c)) cancelPending(desk,c);
    c.proposal=null;
  });
}
function demoExemption(desk,c) {
  return c.tenant==='demo' && !!desk.payment(c).exception;
}
