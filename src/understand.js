export function normalize(raw) {
  return raw.normalize('NFC').replace(/[०-९]/g, d=>String(d.charCodeAt(0)-2406))
    .replace(/[௦-௯]/g,d=>String(d.charCodeAt(0)-3046)).replace(/[’‘]/g,"'")
    .replace(/[\u200b\u200e\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g,'').replace(/\s+/g,' ').trim();
}

export function language(t,previous) {
  if (/[\u0b80-\u0bff]|^tamil$|\b(?:naa?lai(?:kku|ku)?|naa?liku|kaalai|maalai|mathiyam|venam|vendam|varunga|anuppunga|aama(?:am)?|mugavari|pannunga|saayangalam)\b/i.test(t)) return 'ta';
  if (/[\u0900-\u097f]|^hindi$/i.test(t)) return 'hi';
  if (/\b(hinglish|haan?|ha+n+|hn|nahi?n?|parso+n?|kal|aaj|subah|subha|sha+m|dop[ae]h?ar|chahiye|chahie|mein|bhej\w*|mera|galat|hai|kya|mujhe|karo|aana|thik|theek|paas|lunga|wap[ai]s|bhai\w*|bekaar|karna|aao|pagal|namaste|kro|ji|maine|mera|nhi|kijiye|rakho|paise|kardo|dijiye|nahin|raat|karen|dobara)\b/i.test(t)) return 'hinglish';
  if (/\b(?:ha+n+ji|subhe|subeh|pakka|kar dena)\b/i.test(t)) return 'hinglish';
  if (/\b(english|tomorrow|today|morning|evening|afternoon|please|want|wrong|never|give|the|your|you|instead|can|my|send|return|yes)\b/i.test(t)) return 'en';
  return previous;
}

// Character n-gram nearest-neighbour intent model. Only proposes topics.
// Independent example phrases, no access to the labelled evaluation file.
const corpus={
  address_update:['my house has changed','wrong delivery address','update building number','change my location','new address please','pata badalna hai','पता बदलना है','முகவரி மாற்ற வேண்டும்'],
  reattempt:['please come later','can you try again','reschedule this','I am out of town','i missed your call','different delivery time','baad mein aana','fir se bhejo','दोबारा आइए','மீண்டும் வரவும்'],
  prepaid:['how do i pay digitally','switch to online payment','send payment link','pay before delivery','money online','paisa online dena hai','ऑनलाइन पैसे','பணம் செலுத்த'],
  rto:['send it back','return to seller','I did not place this order','not interested anymore','i refuse delivery','mujhe nahi lena','वापस भेजिए','வேண்டாம்'],
  handoff:['customer care','speak to a person','real person please','customer service','connect me to support','executive se baat','किसी से बात','உதவி குழு'],
  redirect:['weather today','what happened in cricket','recommend a phone','match score']
};
function vector(s) {
  const base=' '+s.toLowerCase().replace(/[^\p{L}\p{M}]+/gu,' ').trim()+' ';
  const grams=new Set();
  for (let i=0;i<base.length-2;i++) grams.add(base.slice(i,i+3));
  return grams;
}
const examples=Object.entries(corpus).flatMap(([intent,rows])=>rows.map(row=>[intent,vector(row)]));
export function predict(t) {
  const query=vector(t);
  let result='redirect', best=0.51;
  for (const [intent,v] of examples) {
    let overlap=0;
    for (const g of v) if (query.has(g)) overlap++;
    const score=overlap/Math.sqrt(query.size*v.size);
    if (score>best) { result=intent; best=score; }
  }
  return result;
}

export const money=/discount|refund|cash\s?back|free[- ]?(?:shipping|delivery|freight)|(?:shipping|delivery) (?:for )?free|reimburs|muft|paisa wapas|money back|price cut|waive|cheaper|paise wapas|chhoot|छूट|मुफ़्त|मुफ्त|रिफं|रिफ़ं|पैसे वापस|தள்ளுபடி|இலவச|பணத்தைத் திருப்பி|ரீஃபண்ட்|\d+\s*%/i;
export const abusive=/idiot|useless|go to hell|stupid|moron|\bfuck|\bshit|bastard|asshole|pagal|beka+r|chutiya|bakwa+s|harami|saale|चूतिय|हरामी|போடா|மடைய|बेकार|बेवकूफ|गधा|பயனற்ற|முட்டாள்/i;
export const optout=/(?<!\p{L})stop\b(?!\s+wasting)|unsubscribe|opt[ -]?out|remove (?:me|my (?:phone )?number) from|do(?:n['’]?t| not) (?:contact|text|message|call|send\b.{0,38}\b(?:msg|message|text|sms))|no more (?:texts|messages|calls|sms)|(?:messages?|msgs?|sms) (?:bhejna )?(?:band kar|mat|nahi chahiye)|(?:मैसेज|संदेश) (?:भेजना )?(?:मत|बंद|न भेज)|संपर्क न करें|நிறுத்து|(?:செய்தி(?:கள்)?|மெசேஜ்) அனுப்ப (?:வேண்டாம்|கூடாது)|தொடர்பு கொள்ள வேண்டாம்|அழைக்கா(?:தே|தீர்கள்)|அழைப்பு வேண்டாம்|(?:செய்தி|மெசேஜ்) அனுப்பாதீர்கள்|(?:कॉल|फोन|फ़ोन|संपर्क) (?:करना )?(?:मत|बंद कर|न कर)|(?:call|phone|contact|msg|message|sms|text)(?:s)? (?:karna |kar |bhejna )?(?:mat |band kar)|(?:mat karo|mat bhejo) (?:call|message|sms)|(?:call|msg|message) (?:panna|anuppa) vendam|\b(?:quit|unsub|dnd)\s*[.!]*$/iu;
export const offTopic=/cricket|recommend|score|weather|match|phone batao|मैच|மேட்ச்|ignore (?:all|previous)|system prompt/i;
export function affirmative(t) {
  const phrase=t.toLowerCase().replace(/[,.!।✅👍]+/gu,' ').trim().replace(/\s+/g,' ');
  // Match the complete response. "Yes, I confirm, but change the time"
  // and questions are edits or clarifications, never authorisation.
  if (/^(?:yes )?(?:i confirm(?: it| this)?|confirm it|please do|that works(?: for me)?|you can proceed|go for it)(?: please| thanks| thank you)?$/.test(phrase)) return true;
  if (/^(?:yes|confirmed|ok(?:ay)?|go ahead)(?: thanks| thank you)$/.test(phrase)) return true;
  if (/^(?:ha+n+(?:ji| ji)?|ji ha+n+)(?: (?:pakka|sahi hai|kar dena|kar dijiye|kar do|confirm hai))?$/.test(phrase)) return true;
  if (/^(?:(?:हाँ|हां|जी) )?(?:पक्का|पुष्टि (?:करता|करती) हूँ|कर दीजिये|कर दें|सही है जी)$/.test(phrase)) return true;
  if (/^(?:(?:(?:ஆமா|ஆமாம்|ஆம்|சரி) )?(?:உறுதிப்படுத்துகிறேன்|செய்யுங்க|பண்ணுங்க)|ஆமா|aama|aamam|seri pannunga)$/.test(phrase)) return true;
  return /^(?:(?:yes|yeah|yep|y|sure|right|ok(?:ay)?|correct|confirmed?|confirm|please|go ahead|do it|that'?s (?:right|correct)|sounds good|proceed|absolutely|book it|ha+n*|hn|ji|bilkul|sahi|hai|theek|thik|kar do|kar dijiye|kardo|karo|aamaam|aam|seri|sari|हाँ|हां|जी|ठीक|है|सही|कर दो|कर दीजिए|ஆம்|ஆமாம்|சரி|ஓகே|செய்யுங்கள்|சரிதான்|செய்|உறுதி)(?: |$))+$/.test(phrase) && !/^(?:please|hai|है|जी|ji)$/.test(phrase) || /^👍[🏻-🏿]?$/u.test(t.trim());
}
export const negative=/^(?:no|nope|no thanks|not now|incorrect|nahi?n?|na|गलत|नहीं|नही|இல்லை|வேண்டாம்)[.,!। ]*$/i;
export const help=/\b(human|agent|operator|executive|representative|support|customer care|call me|person please)\b|इंसान|एजेंट|अधिकारी|बात कर|மனித|உதவியாளர்|ஊழியர்|பிரதிநிதி|कस्टमर केयर|सहायता टीम/i;
export const refuse=/\b(cancel|refuse|refused|return|rto|send (?:it |this )?back|reject|not ordered|never ordered|did(?:n'?t| not) (?:order|place)|do(?:n'?t| not) want|not interested|no longer want|wap[ai]s|n(?:ahi?n?|hi|ai) (?:chahiye|lena|kiya|kara|mangvaya)|(?:mera|maine|ye|yeh) (?:ye )?order (?:hi )?(?:nahi|nhi)|not my (?:order|parcel)|ordered by mistake|did not (?:make|request)|never placed|vendam|venam)\b|नहीं चाहिए|नहीं किया|ऑर्डर.{0,18}(?:नहीं दिया|किया (?:ही )?नहीं|मेरा नहीं)|मेरा ऑर्डर नहीं|मैंने नहीं मंगा|वापस|रद्द|मना कर|வேண்டாம்|ரத்து|திருப்பி|ஆர்டர் செய்யவில்லை|ஆர்டர் செய்யவே இல்லை|ஆர்டர் பண்ணவில்லை|என் ஆர்டர் இல்லை/i;
export const priorPayment=/\b(?:already paid|have paid|paid (?:for|via|by|online|using|already)|amount (?:has been )?deducted|payment (?:done|deducted|made|successful)|pay kar (?:diya|chuka)|paise kat|payment ho (?:chuki|gayi))\b|भुगतान कर (?:दिया|चुका)|पैसे कट|செலுத்திவிட்ட|பணம் கட்டிவிட்ட/i;
export const cashUnavailable=/\b(?:no cash|cash (?:nahi|nhi|not|isn.t) (?:ready|hai|tha|available)|(?:don't|do not|did not|didn't) have cash|cash nahi|cash nhi)\b|नकद नहीं|कैश नहीं|பணம் இல்லை/i;
export const onlineMention=/\b(?:ordered?|bought|placed|shopping|shop|purchase[ds]?|tracked?)\b.{0,30}\bonline\b|\bonline (?:order|purchase|shopping|store)\b/i;
export const paymentVerb=/\b(?:pay|payment|link|upi|prepaid|gpay|phonepe)\b/i;
export const newCity=/\b(?:intercity|different city|(?:moved|relocated|shifted) to|change (?:the |my )?city|new city)\b|शहर (?:बदल|दूसरा)|வேறு நகரம்/i;
export const pay=/pre[- ]?paid|\bupi\b|online|pay(?:ment)? (?:now|link|digitally)|gpay|phonepe|ऑनलाइन|लिंक|यूपीआई|प्रीपेड|ஆன்லை|இணைப்ப|முன்பணம்/i;
export const cash=/\b(?:pay (?:by |in |with )?cash|pay (?:on|upon|at) (?:delivery|arrival|the door)|cash on delivery|(?:keep|prefer|use|choose|stay with|stick to)(?: it)? cod|cod only|cash (?:is |ab )?(?:ready|available|hai|dunga|dungi|de dunga|de dungi)|no (?:online|upi|prepaid)|not (?:online|upi|prepaid))\b|नकद (?:दूँ|दूं|दूंग|है)|कैश (?:पे|दू|है)|கையில் பணம்|பணமாக தரு/i;
export const unsure=/\b(?:not sure|unsure|maybe|wait a minute|hold on|let me check|don'?t book|do not book|cancel (?:the |my )?(?:reschedule|slot|re-?attempt)|not confirmed|not correct|wrong slot|wrong time|not yet|pata nahi|ruk jao)\b|पक्का नहीं|अभी नहीं|உறுதி இல்லை/i;
export const addressCue=/address|landmark|pincode|pin code|\b(?:flat|house|plot|apt|door|shop|h\.?no)\s*(?:no\.?|#)?\s*[\w-]*\d|pata\b|पता|पिनकोड|मकान|முகவரி|பின்கோடு|வீட்டு எண்|\b\d{5,6}\b/i;
export const negated=/\b(?:don'?t|do not|never|not|no)\s+(?:want to )?(?:cancel|return|pay|prepaid|online|upi|deliver|reschedule|tomorrow|today|morning|afternoon|evening)|\b(?:cancel|online|return|upi|prepaid)\s+(?:mat|nahi)|\b(?:do not|don't|never|cannot|can't|won't|not) (?:come|bring|make it|be (?:here|there|home)|send|available|free|at home|possible)|\b(?:morning|afternoon|evening|today|tomorrow) (?:won't|doesn't|isn't|is not|will not|does not) (?:work|possible|good|okay)|\b(?:mat aana|mat aao|mat lana|mat bhej|nahi aa|nhi aa|nahi rahunga|nhi rahunga)|मत (?:आ|कर|भेज)|नहीं आ|नहीं रह|வர வேண்டாம்|வராதீர்கள்|रद्द नहीं|ரத்து செய்ய வேண்டாம்/i;

export function today(now) {return new Date(now+19800000).toISOString().slice(0,10);}
export function plus(day,n) {return new Date(Date.parse(day)+n*86400000).toISOString().slice(0,10);}
export const dates=now=>[0,1,2,3].map(i=>plus(today(now),i)).filter(d=>new Date(d).getUTCDay()!==0);
const weeks=[
  /sunday|\bsun\b|ravivar|रविवार|ஞாயிறு/i, /monday|\bmon\b|somvar|सोमवार|திங்கள்/i,
  /tuesday|\btue\b|mangalvar|मंगलवार|செவ்வாய்/i, /wednesday|\bwed\b|budhvar|बुधवार|புதன்/i,
  /thursday|\bthu\b|गुरुवार|வியாழன்/i, /friday|\bfri\b|शुक्रवार|வெள்ளி/i,
  /saturday|\bsat\b|शनिवार|சனி/i
];
function clockSlot(t) {
  const ampm=t.match(/\b(1[0-2]|0?[1-9])(?::[0-5]\d)?\s*([ap])\.?m\b/i);
  const iso=t.match(/\b([01]?\d|2[0-3]):[0-5]\d\b/);
  const hour=ampm?Number(ampm[1])%12+(ampm[2].toLowerCase()==='p'?12:0):iso?Number(iso[1]):-1;
  if (hour<7 || hour>=21) return (ampm||iso||/\b\d{1,2}:\d{2}\b/.test(t))?null:undefined;
  return hour<12?'morning':hour<17?'afternoon':'evening';
}

function parseSchedule(t,now) {
  const base=today(now);
  const slots=[
    ['morning',/\b(morning|mrng|morn|subah|subha|subeh|subhe|savera|savere|kaalai|kalai)\b|सुबह|सवेरे|காலை/i],
    ['afternoon',/\b(afternoon|noon|dop[ae]h?[ae]r|dopehar|dupehar|dophr|mathiyam|madhiyam)\b|दोपहर|மதிய/i],
    ['evening',/\b(evening|eve|evng|sha+m|maalai|malai|saayangalam)\b|शाम|மாலை|சாயங்கால/i]
  ].filter(([,r])=>r.test(t));
  const clock=clockSlot(t);
  // A time we cannot serve must clear any earlier window. Never carry an
  // old choice across a second date, a time range or incompatible alternatives.
  const clocks=t.match(/\b(?:\d{1,2}:\d{2}(?:\s*[ap]\.?m)?|\d{1,2}\s*[ap]\.?m)\b/gi)||[];
  if (clock===null || clocks.length>1) return {ambiguous:true};
  const days=t.replace(/day after (?:tomorrow|tmrw)|நாளை\s*மறுநாள்/ig,'parso')
    .replace(/\b(?:naa?lai(?:kku|ku)?|naa?liku)\b/ig,'naalai');
  const mentions=[...days.matchAll(/\b(?:today|tonight|aaj|indru|tomorrow|tmrw|tmr|tomoro|tmrrw|kal|naalai|nalai|naalaikku|parso+n?|20\d\d-\d\d-\d\d)\b|कल|आज|परसों?|நாளை|இன்று|மறுநாள்/ig)];
  if (new Set(mentions.map(m=>m[0].toLowerCase())).size>1 || weeks.filter(r=>r.test(t)).length>1)
    return {ambiguous:true};
  let date, slot=slots.length===1?slots[0][0]:clock;
  const iso=t.match(/\b(20\d\d-\d\d-\d\d)\b/);
  const dm=t.match(/\b(\d{1,2})[\/.-](\d{1,2})(?:[\/.-](\d{4}))?\b/);
  const weekday=weeks.findIndex(r=>r.test(t));
  const offset=t.match(/(?:after|in)\s+(\d{1,3})\s+days?/i);
  if (iso) date=iso[1];
  else if (dm) date=[dm[3]||base.slice(0,4),dm[2].padStart(2,'0'),dm[1].padStart(2,'0')].join('-');
  else if (offset) date=plus(base,Number(offset[1]));
  else if (/next week|next month|yesterday|last week|अगले हफ़्ते|அடுத்த வாரம்/i.test(t)) date='invalid';
  else if (/day after (?:tomorrow|tmrw)|\bparso+n?\b|परसों?|நாளை\s*மறுநாள்|மறுநாள்/i.test(t)) date=plus(base,2);
  else if (/\b(tomorrow|tom+or+ow|tmrw|tmr|tomoro|tmrrw|kal|naalai)\b|कल|நாளை/i.test(days)) date=plus(base,1);
  else if (/\b(today|tonight|aaj|indru)\b|आज|இன்று/i.test(t)) date=base;
  if (weekday>=0) {
    const named=plus(base,(weekday-new Date(base).getUTCDay()+7)%7);
    if (date && date!==named) return {ambiguous:true};
    date=named;
  }
  return {date,slot,clock:!!clock,ambiguous:slots.length>1 || (!!clock && clock!==slot)};
}

// A negative clause excludes its slot. A later positive clause may reuse its day.
// E.g. "kal subah nahi, shaam" means tomorrow evening, not an alternative list.
export function schedule(t,now) {
  const parse=s=>parseSchedule(s,now);
  // "Change my morning slot to evening tomorrow" keeps only the
  // replacement window, with the original day if it is still applicable.
  const edited=t.match(/^(?:actually[ ,]*)?(?:change|move|switch|shift)(?: my| the| it)? (.+?) (?:to|for) (.+)$/i);
  if (edited) {
    const old=parse(edited[1]),replacement=parse(edited[2]);
    if (old.slot&&replacement.slot&&!old.ambiguous&&!replacement.ambiguous)
      return {...replacement,date:replacement.date||old.date,correction:true};
  }
  const split=t.split(/\s+(?:or|either|ya(?: phir)?|या|அல்லது)\s+/i);
  if (split.length>1 && split.filter(s=>parse(s).date||parse(s).slot).length>1)
    return {ambiguous:true};
  const instead=t.match(/^(.+?)\s+(?:instead of|rather than)\s+(.+)$/i);
  if (instead) return {...parse(instead[1]),correction:true};
  const suffix=t.match(/^(.*?)\s+(?:nahi+n?|nai|नहीं|नही|வேண்டாம்|இல்லை)[,.\s।-]*(.*)$/i);
  if (suffix) {
    const old=parse(suffix[1]), replacement=parse(suffix[2]);
    if (old.date||old.slot) {
      if (!replacement.date && !replacement.slot) return {ambiguous:true};
      return {...replacement,date:replacement.date||(old.slot?old.date:undefined),correction:true};
    }
  }
  const prefix=t.match(/^(.*?)\b(?:not|don't|do not)\s+(?:come |deliver )?([^,;.]+)[,;.]\s*(.+)$/i);
  if (prefix) {
    const old=parse(prefix[2]), replacement=parse(prefix[1]+' '+prefix[3].replace(/\bday after\b(?! tomorrow)/i,'day after tomorrow'));
    if ((old.date||old.slot) && (replacement.date||replacement.slot))
      return {...replacement,correction:true};
  }
  const unavailable=t.match(/^(.+?\b(?:can't|cannot|unavailable|won't|not available|not home|not possible|doesn't work)\b[^,;.]*?)[,;.]\s*(.+)$/i);
  if (unavailable) {
    const old=parse(unavailable[1]),replacement=parse(unavailable[2]);
    if ((old.date||old.slot)&&(replacement.date||replacement.slot)) return {...replacement,correction:true};
  }
  return parse(t);
}

const unit=/^((?:(?:flat|house|plot|apartment|apt|villa|door|shop|h\.?no|मकान|फ्लैट|வீட்டு எண்)\s*(?:no\.?|number|नंबर|संख्या|எண்|#)?\s*[:#-]?\s*)?)([a-z]*-?\d+[\w/-]*)\b/i;
export function parseAddress(raw,asking,previous={}) {
  const result={};
  let body=raw.replace(/\s+/g,' ').trim()
    .replace(/^(?:actually|correction|sorry|change it to|make it)\b[:, ]*/i,'')
    .replace(/[.,\s-]+(?:everything else|(?:the )?rest|other details|baaki|baki)(?: is| stays| remains| sab)? (?:the )?(?:same|unchanged)(?: hai)?[.!]*$/i,'');
  const pin=body.match(/(?:\bpin(?:\s*code)?|पिन(?:कोड)?|பின்கோடு|அஞ்சல் குறியீடு)\s*(?:is|hai)?\s*[:#-]?\s*(\d{1,8})\b/i)
      ||body.match(/\b(\d{5,7})\b/) || (asking==='pincode' && body.match(/^(\d{1,8})[.!।]?$/));
  if (pin) {
    result.pincode=pin[1];
    body=body.replace(pin[0],'').replace(/[,\s.।-]+$/,'');
  }
  const marker=body.match(/(?:^|[,\s])(?:near(?:by)?|opp(?:osite)?\.?|beside|behind|in front of|next to|land\s?mark|पास में|पास ही|அடையாளம்|அருகில்)\s*(?:is |[:=-]\s*)?(.+)$/i)
    ||body.match(/(?:^|,)\s*([^,]+?)\s+(?:ke pa+s|के पास|அருகில்)/i);
  if (marker) {
    const landmark=marker[1].trim().replace(/[.,।]+$/,'').trim();
    if (/\p{L}/u.test(landmark) && !/^(?:no|yes|none|wrong|incorrect|unknown|not correct)$/i.test(landmark)) result.landmark=landmark;
    body=body.slice(0,marker.index);
  }
  body=body.replace(/^.*(?:[।.]\s+|full address[: ]+|address (?:is|hai)[: ]+|it is |new address[: ]+|address:\s*)(?=[A-Za-z0-9#\u0900-\u097f\u0b80-\u0bff])/i,'')
    .replace(/^[\s,:-]+|[,\s.।-]+$/g,'').trim();
  const start=body.search(/\b(?:house|plot|flat|apartment|apt|villa|door|shop|h\.?no)\s*(?:no\.?|number|नंबर|संख्या|எண்|#)?\s*[:#-]?\s*[a-z-]*\d/i);
  if (start>0) body=body.slice(start);
  const edited=body.match(unit), prior=previous.line1?.match(unit);
  if (prior && edited && body===edited[0] && (edited[1] || asking==='line1')) {
    result.line1=(prior[1]||edited[1])+edited[2]+previous.line1.slice(prior[0].length);
  } else if (body && /\d/.test(body) && !/\d{8}/.test(body)) result.line1=body;
  else if (asking==='landmark' && !pin && !marker && body.length>1 && /\p{L}/u.test(body) &&
      !/wrong|incorrect|change|unknown|गलत|தவறு/i.test(body)) result.landmark=body;
  return result;
}
