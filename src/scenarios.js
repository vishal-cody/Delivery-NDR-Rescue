// Judge rooms only. Synthetic utterances are defined here, never templated
// with a name, brand, address, phone, order number or imported conversation.
export const scenarios=[
  {id:'mismatch',group:'Intelligence',title:'Disputed refusal',lang:'hinglish',brand:'Nila Home',attempt:2,reason:'CUSTOMER_REFUSED',
    note:'Compare the courier report with a Hinglish reply about missing change. Check Copilot, then try a demo payment.',
    turn:'Bhai maine order cancel nahi kiya, delivery wale ke paas change nahi tha. Kal evening mein aana, main online payment kar dunga.'},
  {id:'gemini',group:'Intelligence',title:'When work finishes',lang:'en',brand:'Mango Market',attempt:1,reason:'CUSTOMER_NOT_REACHABLE',
    note:'Try one indirect time request with Gemini. Check its suggestion, choose a day and confirm.',
    turn:'Could your rider try once I get off work?',model:true,
    translations:{
      hinglish:'Bhai, kaam ke baad parcel laa sakte ho?',
      hi:'काम के बाद मेरे घर पार्सल ला सकते हैं?',
      ta:'வேலை முடிந்த பிறகு பார்சல் கொண்டு வர முடியுமா?'
    }},
  {id:'edit',group:'Intelligence',title:'Change of plans',lang:'hinglish',brand:'Mango Market',attempt:1,reason:'FUTURE_DELIVERY_REQUESTED',
    note:'Correct a time in the same message. Only the final, confirmed window may be booked.',
    turn:'Kal subah nahi, shaam ko aana please.'},
  {id:'voice',group:'Voice',title:'Multilingual reminder',lang:'en',brand:'Mango Market',attempt:1,reason:'CUSTOMER_NOT_REACHABLE',
    note:'Simulate an unanswered chat, then answer Mira in your browser or send the case to the desk. You can also try the keypad.'},
  {id:'one',group:'Payment',title:'Pay before the first retry',lang:'en',brand:'Asha Studio',attempt:1,reason:'COD_NOT_READY',
    note:'Slots stay locked until the demo payment succeeds. Choose a slot and confirm it separately.'},
  {id:'repeat',group:'Payment',title:'Second failure & retry',lang:'en',brand:'Nila Home',attempt:2,reason:'CUSTOMER_NOT_REACHABLE',
    note:'Start the payment, simulate failure, then retry successfully. Confirm one new attempt and check the receipt.'},
  {id:'recommend',group:'Payment',title:'Advance recommended',lang:'ta',brand:'Kaveri Goods',attempt:1,reason:'COD_NOT_READY',
    note:'Keep cash on delivery or try the optional advance payment. Pending payments pause booking.'},
  {id:'cod',group:'Payment',title:'COD always available',lang:'en',brand:'Mango Market',attempt:3,reason:'CUSTOMER_NOT_REACHABLE',
    note:'Even after three failures, this brand accepts cash. Pick a day and slot without paying.'},
  {id:'courier',group:'Controls',title:'Investigate a missed visit',lang:'en',brand:'Asha Studio',attempt:1,reason:'CUSTOMER_REFUSED',
    note:'Send the reply, take over and inspect Copilot. Record an exception only after checking independent evidence.',
    turn:'No one came to deliver it. I still want the parcel.'},
  {id:'recovery',group:'Controls',title:'Lost TMS response',lang:'en',brand:'Mango Market',attempt:1,reason:'CUSTOMER_NOT_REACHABLE',
    note:'Confirm a slot. The write succeeds but the response and first read are lost. Reconcile and check for one booking.',
    drop:true,pause:true},
  {id:'takeover',group:'Controls',title:'Takeover & STOP',lang:'en',brand:'Mango Market',attempt:1,reason:'CUSTOMER_NOT_REACHABLE',
    note:'Take over this conversation. Send STOP as the customer and verify that further replies are blocked.',turn:'STOP'}
];
export const scenario=id=>scenarios.find(s=>s.id===id);
export function exampleTurn(c) {
  const recipe=scenario(c.scenario);
  return recipe?.translations?.[c.lang]||recipe?.turn;
}
