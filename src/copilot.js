import * as n from './understand.js';

const change=/\b(?:no|without|short of|didn'?t have|did not have|had no|couldn'?t give|didn'?t carry) (?:any |the |enough |small |exact |loose )?(?:change|coins)|(?:change|chh?utte?|khulle?) (?:nahi|nahin|nhi|nai|na)\b|(?:छुट्टे|छुट्टा|खुले पैसे|चेंज).{0,16}(?:नहीं|नही)|சில்லறை.{0,16}(?:இல்லை|இல்ல|கிடைக்கவி)/iu;
const courier=/\b(?:rider|agent|driver|delivery (?:guy|boy|man|wale|wala|person|partner)|courier|bhaiya|unke paas|uske paas)\b|डिलीवरी वाले|कूरियर|டெலிவரி|கூரியர்/i;
const noVisit=/\b(?:did(?: not|n't)|never|nobody|no one) (?:even |actually )?(?:came|come|visit|attempt|called|call|show(?:ed)? up)|(?:aaya|aya|aaye|aay[ae]|pahuncha) (?:hi )?(?:nahi|nhi)|(?:koi|rider|delivery wala) (?:bhi )?(?:nahi|nhi) (?:aaya|aya)|कोई (?:भी )?नहीं आया|आया ही नहीं|வரவே இல்லை|யாரும் வரவில்லை/i;
const denial=/\b(?:did(?: not|n't)|never|haven't|didnt) (?:refuse|reject|decline|cancel)|(?:cancel|mana|refuse|reject) (?:hi )?(?:nahi|nhi|nahin|nai)|(?:nahi|nhi) (?:kiya )?(?:cancel|mana)|(?:मना|रद्द|कैंसिल) (?:तो )?नहीं|மறுக்கவில்லை|ரத்து செய்யவில்லை/i;
const wants=/\b(?:still (?:want|need)|i (?:want|need) (?:the |my )?(?:parcel|order)|dobara|chahiye|receive it|accept it|re-?delivery)\b|चाहिए|लेना है|வேண்டும்|வாங்கிக்கொள்கிறேன்/i;
const noOnline=/\b(?:online|upi|prepaid) (?:nahi|nhi|mat)|(?:no|not|don't|do not) (?:want (?:to )?|send )?(?:pay )?(?:online|upi|prepaid)|ऑनलाइन नहीं|ஆன்லைன் வேண்டாம்/i;
const causes={change:'Cash change unavailable',no_visit:'Customer reports no visit',denied:'Customer disputes refusal',
  cash:'Cash unavailable',address:'Address problem',unavailable:'Customer unavailable',unknown:'Unclear'};
export const reasonText={CUSTOMER_REFUSED:'Delivery refused',CUSTOMER_NOT_REACHABLE:'Customer unreachable',
  ADDRESS_ISSUE:'Address issue',FUTURE_DELIVERY_REQUESTED:'Later delivery requested',COD_NOT_READY:'Cash unavailable'};

// Only categories and dates enter the summary. The original courier report is immutable.
export function observe(c,text,now) {
  const s=n.schedule(text,now);
  const previously=c.analysis||{};
  const denies=denial.test(text);
  const changed=change.test(text);
  const missed=noVisit.test(text);
  const cash=n.cash.test(text)||noOnline.test(text)||/\b(?:take cash|cash at the door|pay cod|cash hi|cod hi)\b/i.test(text);
  const refusalDenied=denies?text.replace(denial,''):text;
  const negated=n.negated.test(cash?refusalDenied.replace(noOnline,''):refusalDenied)&&!s.correction;
  const either=/\b(?:cash|cod)\b.{0,8}\b(?:or|ya)\b.{0,10}\b(?:upi|online|prepaid)|\b(?:upi|online|prepaid)\b.{0,8}\b(?:or|ya)\b.{0,10}\b(?:cash|cod)|ऑनलाइन या नकद|नकद या ऑनलाइन|ஆன்லைன் அல்லது பணம்/i.test(text);
  const clearReturn=!denies&&!negated&&!cash&&!s.correction&&n.refuse.test(text);
  const online=!either&&!cash&&!n.priorPayment.test(text)&&n.pay.test(text)&&
    (!n.onlineMention.test(text)||n.paymentVerb.test(text));
  const mixedReturn=clearReturn&&!!(s.date||s.slot||online);
  const reschedule=!negated&&!clearReturn&&!s.ambiguous&&!either&&(s.date||s.slot);
  const wantsParcel=!!reschedule||denies||(!clearReturn&&wants.test(text));
  const reason=changed?'change':missed?'no_visit':n.cashUnavailable.test(text)?'cash':
    denies?'denied':n.addressCue.test(text)?'address':undefined;
  const mismatch=missed || (denies&&c.reason==='CUSTOMER_REFUSED') ||
    (changed && (c.reason!=='COD_NOT_READY'||courier.test(text))) ||
    (c.reason==='CUSTOMER_REFUSED'&&reason==='cash') ||
    (c.reason==='CUSTOMER_NOT_REACHABLE'&&changed);
  const a=c.analysis={...previously};
  if (reason && (mismatch||!a.mismatch)) a.cause=reason;
  if (mismatch) a.mismatch=true;
  if (denies) a.denies=true;
  if (clearReturn) {a.intent='return';delete a.slot;delete a.date;delete a.payment;}
  else if (wantsParcel) a.intent='receive';
  if (online||cash) a.payment=online?'online':'cash';
  if (reschedule) {
    if (s.date) a.date=s.date;
    if (s.slot) a.slot=s.slot;
  }
  if (n.unsure.test(text)||s.ambiguous||n.negative.test(text)||mixedReturn||negated||either) {
    delete a.date;delete a.slot;
    if (mixedReturn) delete a.intent;
    if (either) delete a.payment;
  }
  return {denies,changed,missed,online,cash,negated,either,reschedule:!!reschedule,clearReturn,mismatch,...s};
}

export function noteSuggestion(c,g) {
  const a=c.analysis??={};
  // Classification can propose a window. It cannot supply the evidence
  // for an allegation or change an already observed customer account.
  const cause=g.cause===a.cause?g.cause:'unknown';
  a.suggestion={topic:g.topic,secondary:g.secondary,slot:g.slot,day:g.day,cause,uncertain:g.uncertain};
  a.source=g.provider;
  if (g.uncertain) return;
  if (g.topic==='reattempt') a.intent='receive';
  if (g.slot) a.slot=g.slot;
  if (g.topic==='prepaid') a.payment='online';
}

export function copilot(c,payment,now) {
  const a=c.analysis||{},last=c.proposal?.action;
  const suspect=!!a.mismatch&&!c.finding;
  const pending=c.operations.some(o=>o.phase!=='verified');
  const active=!['closed','stopped','resolved'].includes(c.state);
  const locked=active&&payment?.locked;
  const explanation=[];
  if (suspect) explanation.push('Customer account differs from the courier report. Check the attempt scan and call record.');
  if (c.disputed) explanation.push('A saved instruction was challenged. Ask dispatch to verify it before taking action.');
  if (pending) explanation.push('Shipment change is unverified. Check its original receipt.');
  if (active&&c.attempt>1) explanation.push('Repeat failure on attempt '+c.attempt+'.');
  if (locked) explanation.push('The booking is locked by the payment policy.');
  if (active&&now-c.created>=7200000) explanation.push('Open for at least two hours.');
  if (c.state==='review'&&c.reviewReason&&!pending&&!c.disputed) explanation.push(c.reviewReason+'.');
  const review=suspect||pending||c.disputed||c.state==='review'||c.state==='human';
  const risk=review?'Review':explanation.length?'Watch':'Standard';
  const summary=[
    a.intent==='receive'?'Customer wants delivery':a.intent==='return'?'Customer requests a return':null,
    a.denies&&a.cause!=='denied'?'Disputes a refusal':null,
    a.cause?causes[a.cause]:null,
    a.payment==='online'?'Prefers online payment':a.payment==='cash'?'Prefers COD':null,
    [a.date,a.slot].filter(Boolean).join(' ')
  ].filter(Boolean);
  let next='Wait for the customer’s reply.';
  let missing=[];
  if (c.state==='stopped') next='Contact blocked. Do not follow up.';
  else if (c.disputed) next='Check dispatch status. Avoid a second booking.';
  else if (pending) next='Reconcile the original write before any other action.';
  else if (c.resolved) next='Saved instruction verified. Await the final courier scan.';
  else if (c.state==='closed') next='Conversation closed.';
  else if (c.state==='human'||c.state==='review') next='Desk review required. Check the timeline before replying.';
  else if (last==='rto') {next='Confirm return intent before sending the parcel back.';missing=['Explicit return confirmation'];}
  else if (last==='address_update'||c.asking) {
    next=last?'Wait for confirmation of the corrected address.':'Complete the address and check serviceability.';
    missing=last?['Address confirmation']:['line1','landmark','pincode'].filter(k=>!c.draft[k]).map(k=>({line1:'House and street',landmark:'Landmark',pincode:'Serviceable PIN'})[k]);
  } else if (last==='prepaid') {next='Confirm the payment link request.';missing=['Link request confirmation'];}
  else if (locked) {
    next=payment.demo?'Complete the simulated payment, then confirm a delivery slot.':'Check the official payment status before booking.';
    missing=['Payment confirmation','Delivery consent'];
  } else if (last==='reattempt') {next='Confirm the latest slot before writing.';missing=['Delivery consent'];}
  else if (a.intent==='receive'||a.payment) {
    next=a.payment==='online'&&!payment?.paid?'Offer online payment and confirm the preferred slot separately.':'Ask for the missing delivery details.';
    missing=[!c.draft.date&&'Eligible day',!c.draft.slot&&'Time window','Delivery consent'].filter(Boolean);
  }
  if (suspect) missing.push('Independent attempt evidence');
  return {summary:summary.join(' · ')||(!c.replied?'Awaiting the first reply.':'No clear delivery preference yet.'),
    reported:reasonText[c.reason],possible:causes[a.cause]||'No alternate explanation',risk,explanation,
    intent:a.intent||a.payment||'unclear',mismatch:!!a.mismatch,suspect,next,missing,
    source:a.source||'local',suggestion:a.suggestion,review:!!review};
}
