// A closed set of simulated outcomes. No UPI handle, bank fields, QR code,
// payment URL or financial SDK is present in either client.
const copy={
  en:['Demo UPI','No money moves. Never enter a PIN.','Start demo payment','Retry payment','Simulate success','Fail','Cancel','Payment pending','Payment failed','Payment cancelled','Payment successful','Slots locked','COD available','Slots open','Payment history'],
  hi:['डेमो UPI','पैसे नहीं कटेंगे। पिन न डालें।','डेमो भुगतान करें','फिर कोशिश करें','सफल दिखाएँ','विफल','रद्द करें','भुगतान बाकी है','भुगतान विफल','भुगतान रद्द','भुगतान सफल','समय अभी बंद','नकद उपलब्ध','समय चुनें','भुगतान का इतिहास'],
  hinglish:['Demo UPI','Paise nahi katenge. PIN mat daalein.','Demo payment karein','Phir koshish karein','Success dikhayein','Fail','Cancel','Payment pending','Payment fail hua','Payment cancel hua','Payment ho gaya','Slots band hain','Cash chalega','Slot chunein','Payment history'],
  ta:['மாதிரி UPI','பணம் பிடிக்கப்படாது. PIN தேவையில்லை.','மாதிரிக் கட்டணம்','மீண்டும் முயலவும்','வெற்றியாகக் காட்டு','தோல்வி','ரத்து','கட்டணம் நிலுவை','கட்டணம் தோல்வி','கட்டணம் ரத்து','கட்டணம் வெற்றி','நேரம் முடக்கம்','ரொக்கம் உண்டு','நேரம் தேர்வு','கட்டண வரலாறு']
};
const esc=v=>String(v??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const money=v=>'₹'+Number(v).toLocaleString('en-IN');
export function checkoutCard(p,lang='en') {
  if (!p?.demo||!p.available&&!p.paid) return '';
  const t=copy[lang]||copy.en, index={pending:7,failed:8,cancelled:9,success:10};
  const state=t[index[p.state]]||'';
  const button=(id,text,primary=false)=>`<button type="button" class="${primary?'paymain':''}" data-pay="${id}" data-version="${esc(p.version)}">${text}</button>`;
  const history=p.history?.map(x=>`<div class="between"><span>#${x.try} · ${t[index[x.state]]}</span><small>${new Date(x.at).toLocaleTimeString('en-IN',{hour:'2-digit',minute:'2-digit',timeZone:'Asia/Kolkata'})}</small></div>`).join('');
  if (p.paid) return `<details class="pay-receipt"><summary>✓ ${t[0]} · ${money(p.amount)} · ${state}</summary>
    <div>${esc(p.brand)} · ${t[1]}</div><b>${t[14]}</b>${history}</details>`;
  return `<div class="payment-card ${p.state}" lang="${lang==='hinglish'?'hi-Latn':lang}">
    <div class="paytitle"><span class="paymark"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16v12H4zM4 7l12-4v4m4 5h-6v3h6"/></svg></span>
      <b>${t[0]}</b><small>${p.paid?t[13]:p.locked?t[11]:t[12]}</small></div>
    <div class="between payvalue"><span>${esc(p.brand)}</span><strong>${money(p.amount)}</strong></div>
    ${state?`<div class="payment-status" role="status">${p.paid?'✓ ':''}${state}</div>`:''}
    ${!p.available?'':`<div class="payactions">${p.pending?button('success',t[4],true)+button('failed',t[5])+button('cancelled',t[6]):button('start',p.state==='idle'?t[2]:t[3],true)}</div>`}
    <small>${t[1]}</small>
    ${history?`<details><summary>${t[14]}</summary>${history}</details>`:''}
  </div>`;
}
