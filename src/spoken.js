// Speech is rendered from validated state, never from a chat transcript.
// The same safe text drives ElevenLabs and browser synthesis. Even an address
// read-back is represented by a request to review it privately on screen.
import {languages,say} from './words.js';
import {today,plus,dates} from './understand.js';

const lines={
  hello:[
    'Hi, I’m Mira, Dellivery’s AI assistant. We missed your delivery. When can we try again?',
    'नमस्ते! मैं मीरा, Dellivery की AI assistant हूँ। आपका parcel deliver नहीं हो पाया। दोबारा कब आएँ?',
    'नमस्ते! मैं मीरा, डेलिवरी की एआई सहायक हूँ। आपका पार्सल नहीं पहुँच पाया। हम दोबारा कब आएँ?',
    'வணக்கம்! நான் டெல்லிவரியின் ஏஐ உதவியாளர் மீரா. உங்கள் பார்சலை வழங்க முடியவில்லை. மீண்டும் எப்போது வரலாம்?'
  ],
  intro:['Hi, I’m Mira, Dellivery’s AI assistant.','नमस्ते, मैं मीरा, Dellivery की AI assistant हूँ।',
    'नमस्ते, मैं मीरा, डेलिवरी की एआई सहायक हूँ।','வணக்கம், நான் டெல்லிவரியின் ஏஐ உதவியாளர் மீரா.'],
  day:['Which day works for you?','कौन सा दिन ठीक रहेगा?','किस दिन आना ठीक रहेगा?','எந்த நாள் உங்களுக்கு வசதியாக இருக்கும்?'],
  slots:['{day}, would you prefer morning, afternoon or evening?',
    '{day} आपको morning, afternoon या evening में delivery चाहिए?',
    '{day} आपको सुबह, दोपहर या शाम में से कौन सा समय ठीक लगेगा?',
    '{day} காலை, மதியம் அல்லது மாலை, எந்த நேரம் வசதியாக இருக்கும்?'],
  choose:['What day and time would suit you?','किस दिन और किस time पर आएँ?','किस दिन और कितने बजे आएँ?','எந்த நாள், எந்த நேரத்தில் வரலாம்?'],
  reattempt:['Shall I schedule delivery for {day}, {slot}?','ठीक है। {day} {slot} की delivery confirm कर दूँ?',
    'जी, {day} {slot} की डिलीवरी तय कर दूँ?','சரி. {day} {slot} டெலிவரியை உறுதி செய்யலாமா?'],
  done:['Delivery is confirmed for {day}, {slot}. Thank you!',
    '{day} {slot} की delivery confirm हो गई है। Thank you!',
    '{day} {slot} की डिलीवरी तय हो गई है। धन्यवाद!',
    '{day} {slot} டெலிவரி உறுதி செய்யப்பட்டது. நன்றி!'],
  invalid:['That date isn’t available. Please choose one of the days on screen.',
    'उस दिन delivery नहीं हो सकती। Screen पर दिख रहे दिनों में से कोई दिन चुनिए।',
    'उस दिन डिलीवरी नहीं हो सकती। कृपया दिखाए गए दिनों में से एक चुनें।',
    'அந்த நாள் கிடைக்கவில்லை. திரையில் உள்ள நாட்களில் ஒன்றைத் தேர்வு செய்யவும்.'],
  private:['I’ve paused the microphone. Type the corrected address, landmark and postcode privately on screen.',
    'Mic बंद है। नया address, landmark और pin code screen पर type कीजिए।',
    'माइक बंद है। नया पता, पास की निशानी और पिन कोड स्क्रीन पर लिखिए।',
    'மைக்ரோஃபோனை நிறுத்தியுள்ளேன். புதிய முகவரி, அருகிலுள்ள அடையாளம், அஞ்சல் குறியீட்டைத் திரையில் தட்டச்சு செய்யவும்.'],
  checkAddress:['Please review the address on screen. Confirm there if it’s correct.',
    'Screen पर address check कीजिए। सही है तो वहीं confirm कीजिए।',
    'स्क्रीन पर पता जाँचिए। सही हो तो वहीं पुष्टि कीजिए।',
    'திரையில் முகவரியைச் சரிபார்க்கவும். சரியாக இருந்தால் அங்கேயே உறுதிப்படுத்தவும்.'],
  locked:['This brand requires advance payment. Try the demo payment on screen. No money will move.',
    'इस brand के लिए advance payment ज़रूरी है। Screen पर demo payment कीजिए। पैसे नहीं कटेंगे।',
    'इस ब्रांड के लिए अग्रिम भुगतान ज़रूरी है। स्क्रीन पर डेमो भुगतान करें। पैसे नहीं कटेंगे।',
    'இந்த நிறுவனத்திற்கு முன்பணம் தேவை. திரையில் மாதிரிக் கட்டணம் செலுத்தவும். பணம் பிடிக்கப்படாது.'],
  pending:['Please finish or cancel the demo payment on screen.',
    'Screen पर demo payment पूरा या cancel कीजिए।','स्क्रीन पर डेमो भुगतान पूरा करें या रद्द करें।',
    'திரையில் மாதிரிக் கட்டணத்தை முடிக்கவும் அல்லது ரத்து செய்யவும்.'],
  paid:['The demo payment worked.','Demo payment हो गया।','डेमो भुगतान पूरा हुआ।','மாதிரிக் கட்டணம் வெற்றி.'],
  confirmedLink:['The demo payment link was requested. Payment is still pending.',
    'Demo link request हो गई है। Payment अभी बाकी है।','डेमो लिंक का अनुरोध हो गया है। भुगतान अभी बाकी है।',
    'மாதிரி இணைப்பு கோரப்பட்டது. கட்டணம் இன்னும் நிலுவையில் உள்ளது.'],
  badPin:['That postcode is invalid or outside our service area. Type a six-digit postcode.',
    'ये pin code valid नहीं है या service area से बाहर है। सही pin type कीजिए।',
    'यह पिन कोड गलत है या सेवा क्षेत्र से बाहर है। सही पिन कोड लिखें।',
    'இந்த அஞ்சல் குறியீடு தவறானது அல்லது சேவைப் பகுதிக்கு வெளியே உள்ளது. சரியான குறியீட்டை உள்ளிடவும்.'],
  near:['Please type a nearby landmark.','पास का landmark type कीजिए।','पास की कोई निशानी लिखें।','அருகிலுள்ள அடையாளத்தைத் தட்டச்சு செய்யவும்.'],
  pin:['Please type your six-digit postcode.','छह digit का pin code type कीजिए।','छह अंकों का पिन कोड लिखें।','ஆறு இலக்க அஞ்சல் குறியீட்டை உள்ளிடவும்.'],
  return:['Shall I return this parcel to the seller?','क्या parcel seller को वापस भेज दूँ?',
    'क्या पार्सल विक्रेता को वापस भेज दूँ?','இந்தப் பார்சலை விற்பனையாளருக்குத் திருப்பி அனுப்பலாமா?'],
  review:['I can’t verify that yet. The delivery team will check it.',
    'अभी verify नहीं हुआ है। Delivery team इसे check करेगी।','अभी पुष्टि नहीं हुई है। हमारी टीम इसकी जाँच करेगी।',
    'இன்னும் உறுதி செய்ய முடியவில்லை. டெலிவரி குழு சரிபார்க்கும்.'],
  clarify:['What would you like to change? The day, the time, or both?',
    'क्या बदलना है, दिन, time या दोनों?','क्या बदलना है, दिन, समय या दोनों?','நாள், நேரம் அல்லது இரண்டையும் மாற்ற வேண்டுமா?'],
  mismatch:['I’ve flagged that for review.','मैंने इसे review के लिए भेज दिया है।','मैंने जाँच के लिए दर्ज कर लिया है।','சரிபார்க்கக் குறித்துள்ளேன்.'],
  still:['Are you still there? You can speak or type your reply.',
    'आप सुन रहे हैं? बोलिए या type कीजिए।','क्या आप सुन रहे हैं? बोलें या लिखें।','கேட்கிறதா? பேசலாம் அல்லது தட்டச்சு செய்யலாம்.'],
  goodbye:['I’ll end the call for now. You can continue in chat. Goodbye.',
    'अभी call रखती हूँ। आप chat में बात कर सकते हैं। नमस्ते।',
    'अभी कॉल समाप्त करती हूँ। आप चैट में बात कर सकते हैं। नमस्ते।',
    'இப்போது அழைப்பை முடிக்கிறேன். அரட்டையில் தொடரலாம். நன்றி.']
};

export function calendarDay(iso,lang,now,short=false) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)||!Number.isFinite(Date.parse(iso))) return '';
  const base=today(now);
  const i=[base,plus(base,1),plus(base,2)].indexOf(iso);
  const relative={en:['today','tomorrow','the day after tomorrow'],hi:['आज','कल','परसों'],
    hinglish:['आज','कल','परसों'],ta:['இன்று','நாளை','நாளை மறுநாள்']}[lang][i];
  if (short&&relative) return relative;
  const locale={en:'en-IN',hi:'hi-IN',hinglish:'hi-IN',ta:'ta-IN'}[lang];
  const day=new Intl.DateTimeFormat(locale,{timeZone:'Asia/Kolkata',day:'numeric',month:'long',weekday:'long'}).format(new Date(iso));
  return relative?relative+', '+day:day;
}

export function spokenReply(desk,c,call,{initial=false,payment,discrepancy=false}={}) {
  const {lang}=call;
  const l=languages.indexOf(lang),now=desk.now();
  const original=key=>say({lang},key);
  const phrase=(key,fields={})=>lines[key][l].replace(/\{(\w+)\}/g,(_,k)=>fields[k]||'');
  const date=(v,short)=>calendarDay(v,lang,now,short);
  const window=slot=>['morning','afternoon','evening'].includes(slot)?say({lang:lang==='hinglish'?'hi':lang},slot):'';
  const result=(kind,prompt,privateText=false)=>({kind,prompt,privateText});
  const p=desk.payment(c),proposal=c.proposal,op=c.operations.find(o=>o.action!=='opt_out');
  const matches=key=>c.messages.at(-1)?.sender==='agent'&&c.messages.at(-1).text===say(c,key);
  if (desk.stopped(c)||c.state==='stopped') return result('stopped','');
  if (c.state==='human') return result('human','');
  if (c.state==='review'||c.state==='syncing'||op&&op.phase!=='verified')
    return result('review',op?phrase('review'):original('handoff'));
  if (c.state==='closed') return result('closed',original('abuse'));
  if (c.state==='resolved'||op) {
    if (!op||op.phase!=='verified'||c.state!=='resolved'||op.action!==c.outcome) return result('review',phrase('review'));
    if (op.action==='reattempt') {
      const day=date(op.payload.date),slot=window(op.payload.slot);
      return day&&slot?result('verified',phrase('done',{day,slot})):result('review',phrase('review'));
    }
    if (op.action==='prepaid') return result('verified',phrase('confirmedLink'));
    if (['address_update','rto'].includes(op.action)) return result('verified',original('done_'+op.action));
    return result('review',phrase('review'));
  }
  const intro=initial?phrase('intro')+' ':'';
  const prefix=(payment==='success'?phrase('paid')+' ':'')+(discrepancy?phrase('mismatch')+' ':'');
  if (proposal?.action==='address_update') return result('address',phrase('checkAddress'),true);
  if (c.asking||!c.replied&&c.reason==='ADDRESS_ISSUE') {
    const key=c.asking==='landmark'?'near':c.asking==='pincode'?(matches('badpin')?'badPin':'pin'):'private';
    return result('address',intro+phrase(key),true);
  }
  if (proposal?.action==='rto') return result('confirm',phrase('return'));
  if (proposal?.action==='prepaid') return result('confirm',original('prepaid'));
  if (p.pending) return result('payment',phrase('pending'));
  if (payment==='failed'||payment==='cancelled')
    return result('payment',original(payment==='failed'?'demoFailed':'demoCancelled')+(p.locked?'':' '+phrase('choose')));
  if (c.outcome==='no_promise'&&matches('policy')) return result('policy',original('policy'));
  if (p.locked) return result('payment',intro+prefix+(p.available?phrase('locked'):original('handoff')));
  if (proposal?.action==='reattempt') {
    const {slot,date:iso}=proposal.payload;
    if (!window(slot)||!dates(now).includes(iso)) return result('invalid',phrase('invalid'));
    const qualifier=c.draft.clock?original('window')+' ':'';
    return result('confirm',prefix+qualifier+phrase('reattempt',{day:date(iso),slot:window(slot)}));
  }
  if (matches('demoOptional')||p.recommended&&!c.replied)
    return result('payment',intro+prefix+original('demoOptional'));
  if (initial&&!c.replied) {
    if (matches('restricted')||!desk.rules(c).actions.includes('reattempt')) return result('intro',intro+original('restricted'));
    if (c.reason==='CUSTOMER_REFUSED'||c.reason==='COD_NOT_READY'&&p.payable)
      return result('intro',intro+original(c.reason));
    return result('intro',phrase('hello'));
  }
  if (c.messages.at(-1)?.text===say(c,'invalid',{dates:dates(now).join(', ')})) return result('invalid',phrase('invalid'));
  if (matches('whichPay')||matches('both')) return result('clarify',original(matches('both')?'both':'whichPay'));
  if (matches('clarify')) return result('clarify',phrase('clarify'));
  if (matches('redirect')) return result('clarify',original('redirect'));
  if (c.draft.date&&dates(now).includes(c.draft.date)) return result('slots',prefix+phrase('slots',{day:date(c.draft.date,true)}));
  if (c.draft.slot) return result('day',prefix+phrase('day'));
  return result('choose',prefix+phrase('choose'));
}

export function silencePrompt(lang,end) {
  return lines[end?'goodbye':'still'][languages.indexOf(lang)];
}
