const phrases = {
  restricted:['We couldn’t complete the delivery. Tell us how we can help or ask for our team.', 'Delivery nahi ho paayi. Kaise madad karein? Aap team se bhi baat kar sakte hain.', 'डिलीवरी नहीं हो पाई। बताएं हम कैसे मदद कर सकते हैं या टीम से बात करें।', 'டெலிவரி முடியவில்லை. எப்படி உதவலாம்? எங்கள் குழுவையும் அணுகலாம்.'],
  keepCash:['Cash on delivery is still selected.', 'Payment cash on delivery hi rahega.', 'भुगतान डिलीवरी पर नकद ही रहेगा।', 'டெலிவரியின் போது பணமாகச் செலுத்தலாம்.'],
  window:['I can request a time slot, but can’t guarantee the exact hour.', 'Slot chun sakte hain, exact time ki guarantee nahi hai.', 'हम समय का स्लॉट चुन सकते हैं। ठीक उसी घंटे की गारंटी नहीं है।','குறிப்பிட்ட நேரத்திற்கு உத்தரவாதம் இல்லை. நேரப் பகுதியை மட்டும் தேர்ந்தெடுக்கலாம்.'],
  hello:['Hi!','Namaste!','नमस्ते!','வணக்கம்!'],
  intro:['Dellivery here about your {brand} order.','Dellivery se aapke {brand} order ke liye message hai.','यह आपके {brand} ऑर्डर के बारे में Dellivery का संदेश है।','உங்கள் {brand} ஆர்டர் குறித்து Dellivery இன் செய்தி.'],
  CUSTOMER_NOT_REACHABLE:['We couldn’t reach you. When can we try again?', 'Aapse baat nahi ho paayi. Dobara kab aayein?', 'आपसे संपर्क नहीं हो पाया। दोबारा कब आएँ?', 'உங்களைத் தொடர்பு கொள்ள முடியவில்லை. மீண்டும் எப்போது வரலாம்?'],
  FUTURE_DELIVERY_REQUESTED:['You asked for a later delivery. Which day and slot work?', 'Aapko delivery baad mein chahiye thi. Kaunsa din aur samay theek hai?', 'आपने बाद में डिलीवरी चाही थी। कौन सा दिन और समय ठीक है?', 'பிறகு டெலிவரி கேட்டிருந்தீர்கள். எந்த நாள், எந்த நேரம் வசதி?'],
  ADDRESS_ISSUE:['We couldn’t locate the address. Please send the house number, street, nearby landmark and six-digit PIN.', 'Pata nahi mila. House number, gali, paas ki nishani aur 6 digit ka PIN bhejiye.', 'पता नहीं मिला। मकान नंबर, गली, पास की पहचान और 6 अंकों का पिनकोड भेजें।','முகவரியைக் கண்டுபிடிக்க முடியவில்லை. வீட்டு எண், தெரு, அருகிலுள்ள அடையாளம், ஆறு இலக்க அஞ்சல் குறியீடு அனுப்பவும்.'],
  CUSTOMER_REFUSED:['Delivery was declined. Would you like another attempt or should we return the parcel?', 'Delivery mana ki gayi thi. Dobara laayein ya parcel wapas bhejein?', 'डिलीवरी लेने से मना किया गया था। फिर से लाएँ या पार्सल वापस भेजें?', 'டெலிவரி மறுக்கப்பட்டது. மீண்டும் கொண்டு வரவா அல்லது திருப்பி அனுப்பவா?'],
  COD_NOT_READY:['Cash wasn’t available. Would you like a payment link or a different delivery time?', 'Cash ready nahi tha. Online payment link chahiye ya doosra samay?', 'नकद तैयार नहीं था। ऑनलाइन भुगतान का लिंक चाहिए या डिलीवरी का नया समय?', 'பணம் தயாராக இல்லை. ஆன்லைன் கட்டண இணைப்பு வேண்டுமா அல்லது வேறு நேரத்தில் வரலாமா?'],
  slots:['Morning, afternoon or evening?','Subah, dopahar ya shaam?','सुबह, दोपहर या शाम?', 'காலை, மதியம் அல்லது மாலை?'],
  when:['Please choose a day and slot.', 'Din aur time bataiye.', 'दिन और समय बताइए।','நாளையும் நேரத்தையும் சொல்லவும்.'],
  day:['Which day should we come?', 'Kis din aayein?', 'किस दिन आएँ?', 'எந்த நாள் வரலாம்?'],
  invalid:['We deliver from today through the next three days, except Sunday. Please choose another date from {dates}.','Aaj se agle 3 din tak, Sunday chhod kar. Inmein se din chuniye — {dates}.','आज से अगले 3 दिनों तक, रविवार छोड़कर। कोई और तारीख चुनें — {dates}।','இன்று முதல் அடுத்த 3 நாட்கள் வரை, ஞாயிறு தவிர. வேறு தேதி தேர்ந்தெடுக்கவும் — {dates}.'],
  line1:['Please send the house or flat number and street or locality.', 'House ya flat number aur gali ya area bhejiye.', 'मकान या फ्लैट नंबर और गली या इलाका बताएं।','வீட்டு எண் மற்றும் தெரு அல்லது பகுதியைக் குறிப்பிடவும்.'],
  landmark:['What’s a nearby landmark?', 'Paas mein kaunsi nishani hai?', 'पास की कोई पहचान बताएं।', 'அருகில் என்ன அடையாளம் உள்ளது?'],
  pincode:['Please send a six-digit PIN code.', '6 digit ka PIN bhejiye.', '6 अंकों का पिनकोड भेजें।', 'ஆறு இலக்க அஞ்சல் குறியீடு அனுப்பவும்.'],
  badpin:['That PIN is invalid or outside our delivery area. Please check and send a serviceable six-digit PIN.', 'Yeh PIN galat hai ya yahan delivery nahi hoti. Sahi 6 digit ka PIN bhejiye.', 'यह पिनकोड गलत है या सेवा क्षेत्र से बाहर है। सही 6 अंकों का पिनकोड भेजें।', 'இந்த அஞ்சல் குறியீடு தவறானது அல்லது சேவை இல்லை. சரியான ஆறு இலக்கக் குறியீட்டை அனுப்பவும்.'],
  morning:['morning','subah','सुबह','காலை'],
  afternoon:['afternoon','dopahar','दोपहर','மதியம்'],
  evening:['evening','shaam','शाम','மாலை'],
  reattempt:['Try delivery on {date}, {slot}?','{date}, {slot} ko dobara laayein?', '{date}, {slot} को डिलीवरी फिर करें?', '{date}, {slot} மீண்டும் டெலிவரி செய்யலாமா?'],
  address_update:['Update the delivery address to {address}?','Naya pata {address} kar dein?', 'डिलीवरी का पता {address} कर दें?', 'டெலிவரி முகவரியை {address} என மாற்றலாமா?'],
  prepaid:['Switch from cash to prepaid and request a payment link from Dellivery?', 'Cash ki jagah prepaid karke Dellivery ka payment link mangayein?', 'नकद की जगह प्रीपेड करके Dellivery से भुगतान लिंक मँगाएँ?', 'பணத்திற்குப் பதில் முன்பணம் செலுத்த Dellivery கட்டண இணைப்பைக் கோரலாமா?'],
  rto:['Return this parcel to the seller? Delivery will stop.', 'Parcel seller ko wapas bhejein? Delivery ruk jayegi.', 'पार्सल विक्रेता को वापस भेज दें? डिलीवरी रुक जाएगी।','பார்சலை விற்பனையாளருக்குத் திருப்பி அனுப்பவா? டெலிவரி நிறுத்தப்படும்.'],
  confirm:['Reply Yes to confirm or send a correction.', 'Haan likhein ya badlav batayein.', 'पुष्टि के लिए हाँ लिखें या बदलाव बताएं।', 'உறுதிப்படுத்த ஆம் எனச் சொல்லவும் அல்லது திருத்தத்தை அனுப்பவும்.'],
  done_reattempt:['Confirmed for {date}, {slot}. Thank you!', '{date}, {slot} ki delivery confirm hai. Dhanyavaad!', '{date}, {slot} की डिलीवरी तय है। धन्यवाद!', '{date}, {slot} டெலிவரி உறுதியானது. நன்றி!'],
  done_address_update:['The delivery address has been updated. Thank you!', 'Pata update ho gaya. Dhanyavaad!', 'पता बदल दिया गया है। धन्यवाद!', 'முகவரி மாற்றப்பட்டது. நன்றி!'],
  done_prepaid:['Dellivery has requested online payment. Please use the official payment link. Payment is still pending.', 'Dellivery ka official payment link use karein. Payment abhi baaki hai.', 'Dellivery के आधिकारिक लिंक से भुगतान करें। भुगतान अभी बाकी है।','Dellivery இன் அதிகாரப்பூர்வ இணைப்பில் பணம் செலுத்தவும். கட்டணம் இன்னும் நிலுவையில் உள்ளது.'],
  done_rto:['The return is confirmed. Thank you for letting us know.', 'Parcel ki wapsi confirm ho gayi. Batane ke liye shukriya.', 'पार्सल की वापसी तय है। बताने के लिए धन्यवाद।', 'பார்சல் திரும்ப அனுப்புவது உறுதியானது. தெரிவித்ததற்கு நன்றி.'],
  stop:['You’ve opted out. We won’t message you again.', 'Messages band kar diye hain. Ab aur message nahi aayega.', 'संदेश बंद कर दिए हैं। अब और संदेश नहीं भेजेंगे।','செய்திகள் நிறுத்தப்பட்டன. இனி உங்களுக்கு செய்தி அனுப்ப மாட்டோம்.'],
  abuse:['Sorry for the trouble. I’ll close this chat. Our support team is available through Dellivery.', 'Takleef ke liye maafi. Chat band kar rahe hain. Madad ke liye Dellivery support se baat karein.', 'असुविधा के लिए खेद है। बातचीत यहीं बंद करते हैं। मदद के लिए Dellivery सहायता टीम से संपर्क करें।','சிரமத்திற்கு மன்னிக்கவும். உரையாடலை முடிக்கிறேன். உதவிக்கு Dellivery குழுவைத் தொடர்பு கொள்ளவும்.'],
  policy:['I can’t offer discounts, refunds or free delivery. Would you prefer another delivery attempt or a return?', 'Discount, refund ya free delivery nahi de sakte. Dobara delivery ya return?', 'हम छूट, रिफ़ंड या मुफ़्त डिलीवरी का वादा नहीं कर सकते। दोबारा डिलीवरी या वापसी?', 'தள்ளுபடி, பணத்தைத் திருப்பித் தருதல் அல்லது இலவச டெலிவரி அளிக்க முடியாது. மீண்டும் டெலிவரியா அல்லது திருப்பி அனுப்பவா?'],
  redirect:['I can help with this delivery. Would you like to reschedule, fix the address or return the parcel?', 'Delivery mein madad kar sakte hain. Naya time, pata badalna hai ya return?', 'मैं इस डिलीवरी में मदद कर सकता हूँ। नया समय, पता बदलना या वापसी?', 'இந்த டெலிவரிக்கு உதவ முடியும். வேறு நேரம், முகவரி மாற்றம் அல்லது திருப்பி அனுப்ப வேண்டுமா?'],
  handoff:['I’m passing this to our delivery team for review.', 'Hamari delivery team aage madad karegi.', 'आगे की मदद के लिए डिलीवरी टीम को बता दिया है।', 'மேலும் உதவ டெலிவரி குழுவுக்கு அனுப்புகிறேன்.'],
  uncertain:['I can’t confirm the change yet. Our delivery team will check before taking further action.', 'Abhi badlav confirm nahi hua. Delivery team pehle check karegi.', 'बदलाव की पुष्टि अभी नहीं हुई। हमारी टीम पहले जाँच करेगी।','மாற்றம் இன்னும் உறுதியாகவில்லை. எங்கள் குழு முதலில் சரிபார்க்கும்.'],
  reminder:['One reminder about your {brand} parcel. Do you still need delivery help?', 'Aapke {brand} parcel ki yaad dila rahe hain. Delivery mein madad chahiye?', 'आपके {brand} पार्सल की याद दिला रहे हैं। डिलीवरी में मदद चाहिए?', 'உங்கள் {brand} பார்சல் பற்றிய நினைவூட்டல். டெலிவரிக்கு உதவி வேண்டுமா?']
};
export const languages=['en','hinglish','hi','ta'];
export function say(c,key,vars={}) {
  const phrase=phrases[key]?.[languages.indexOf(c.lang)] || phrases[key]?.[0];
  if (!phrase) throw new Error('Unknown message template');
  return phrase.replace(/\{(\w+)\}/g, (_,k)=>vars[k]??c[k]??'');
}
