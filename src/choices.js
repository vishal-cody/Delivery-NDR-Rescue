import {dates} from './understand.js';
import {say,languages} from './words.js';

const phrases={
  confirm:['Yes, confirm','Haan, kar do','हाँ, कर दीजिए','ஆம், சரி'],
  no:['No','Nahi','नहीं','இல்லை'],
  prepaid:['Send a UPI link','UPI link bhejiye','यूपीआई लिंक भेजें','ஆன்லைனில் செலுத்தலாம்'],
  cash:['I will pay cash','Cash de dunga','मैं नकद दूंगा','பணமாக தருகிறேன்'],
  rto:['Return the parcel','Wapas bhej do','वापस भेजें','திருப்பி அனுப்பவும்'],
  human:['Speak to a person','Agent se baat karni hai','एजेंट से बात करें','மனித உதவியாளர்']
};
const languageNames={en:'English',hinglish:'Hinglish',hi:'हिन्दी',ta:'தமிழ்'};

// Quick replies travel through the same parser as typed messages. Never send
// an action name, a pre-authorized write or a data link to the browser.
export function choices(desk,c) {
  const rules=desk.rules(c);
  if (desk.stopped(c) || !['active','waiting','confirm'].includes(c.state) ||
      !rules.languages.includes(c.lang) || ['menu','confirm'].includes(c.voice?.stage)) return [];
  const lang=languages.indexOf(c.lang);
  const option=key=>({text:phrases[key][lang]});
  if (c.proposal) return [option('confirm'),option('no'),option('human')];
  if (c.unknown&&!c.replied) return rules.languages.map(k=>({text:languageNames[k]}));
  const items=[];
  if (c.asking||(c.reason==='ADDRESS_ISSUE'&&!c.replied)) return [option('human')];
  const pay=desk.payment(c);
  if (pay.locked) {
    if (!pay.demo&&!pay.pending&&pay.payable) items.push(option('prepaid'));
    if (rules.actions.includes('rto')) items.push(option('rto'));
    return [...items,option('human')];
  }
  if (c.reason==='COD_NOT_READY'&&!c.replied) {
    if (c.mode==='COD' && !pay.available && rules.actions.includes('prepaid')) items.push(option('prepaid'));
    if (c.mode==='COD' && rules.actions.includes('reattempt')) items.push(option('cash'));
  } else {
    if (c.reason==='CUSTOMER_REFUSED' && rules.actions.includes('rto')) items.push(option('rto'));
    if (rules.actions.includes('reattempt')) {
      if (!c.draft.date) {
        const locale={en:'en-IN',hi:'hi-IN',hinglish:'en-IN',ta:'ta-IN'}[c.lang];
        const fmt=new Intl.DateTimeFormat(locale,{weekday:'short',day:'numeric',month:'short',timeZone:'Asia/Kolkata'});
        for (const day of dates(desk.now())) items.push({label:fmt.format(new Date(day)),text:day});
      } else {
        for (const slot of ['morning','afternoon','evening']) items.push({text:say(c,slot)});
      }
    }
  }
  return [...items,option('human')];
}
