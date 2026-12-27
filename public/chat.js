import {checkoutCard} from './checkout.js';
const $=id=>document.getElementById(id);
const [id,ticket]=location.hash.slice(1).split('/');
const words={
  en:['Message','Send','Send STOP to opt out of future messages.','Messages disabled','The conversation changed. Review the latest message before replying.','Support'],
  hinglish:['Message likhiye','Bhejein','Messages band karne ke liye STOP likhiye.','Messages band hain.','Chat badal gayi hai. Naya message dekh kar reply kijiye.','Support'],
  hi:['संदेश लिखें','भेजें','संदेश बंद करने के लिए STOP लिखें।','संदेश बंद हैं।','नया संदेश आया है। जवाब देने से पहले उसे पढ़ें।','सहायता'],
  ta:['செய்தி எழுதவும்','அனுப்பு','செய்திகளை நிறுத்த STOP என அனுப்பவும்.','செய்திகள் நிறுத்தப்பட்டன.','புதிய செய்தி வந்துள்ளது. பதிலளிக்கும் முன் அதைச் சரிபார்க்கவும்.','உதவி']
};
let count=-1,busy=false,options='',changed=false,payView='';

function render(c) {
  const [placeholder,action,hint,disabled,stale,support]=words[c.lang]||words.en;
  const stopped=c.state==='stopped';
  document.documentElement.lang=c.lang==='hinglish'?'hi-Latn':c.lang;
  $('text').placeholder=placeholder;
  $('text').setAttribute('aria-label',placeholder);
  $('submit').textContent=action;
  $('info').textContent=c.brand+' · '+c.awb;
  $('hint').textContent=stopped?disabled:changed?stale:hint;
  $('hint').classList.toggle('warning',changed&&!stopped);
  const nextCard=stopped?'':checkoutCard(c.payment,c.lang);
  if (c.messages.length!==count||nextCard!==payView) {
    const feed=$('feed');
    const following=feed.scrollHeight-feed.clientHeight-feed.scrollTop<70 || count<0;
    feed.querySelector('.payment-card,.pay-receipt')?.remove();
    if (count<0 || count>c.messages.length) {feed.replaceChildren();count=0;}
    for (const m of c.messages.slice(count)) {
      const el=document.createElement('div');
      el.className='bubble '+(m.sender==='customer'?'mine':'');
      el.textContent=m.text;
      const when=document.createElement('small');
      when.textContent=(m.sender==='ops'?support+' · ':'')+new Date(m.at).toLocaleTimeString('en-IN',
        {hour:'2-digit',minute:'2-digit',timeZone:'Asia/Kolkata'});
      el.append(when);feed.append(el);
    }
    count=c.messages.length;
    if (nextCard) feed.insertAdjacentHTML('beforeend',nextCard);
    if (following||c.messages.at(-1)?.sender==='customer'||nextCard!==payView) feed.scrollTop=feed.scrollHeight;
    payView=nextCard;
  }
  $('chatbox').hidden=stopped;
  const fingerprint=JSON.stringify([count,c.choices]);
  if (fingerprint!==options) {
    options=fingerprint;
    const box=$('choices');
    box.replaceChildren();
    box.hidden=stopped||!c.choices?.length;
    for (const choice of c.choices||[]) {
      const b=document.createElement('button');
      b.textContent=choice.label||choice.text;
      const version=count;
      b.onclick=()=>send(choice.text,version,true);
      box.append(b);
    }
    $('feed').scrollTop=$('feed').scrollHeight;
  }
}
async function request(text,revision,payment) {
  const res=await fetch('/api/chat',{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify(payment?{id,ticket,...payment}:{id,ticket,text,revision})});
  if (res.status===409&&(text||payment)) {changed=true;return request();}
  if (!res.ok) throw new Error();
  render(await res.json());
}
async function update(text,revision,payment) {
  if (busy&&!text&&!payment) return;
  if (busy) {await busy;return update(text,revision,payment);}
  let finish;
  busy=new Promise(resolve=>{finish=resolve;});
  try {
    if (text||payment) changed=false;
    await request(text,revision,payment);
    return !changed;
  } catch {
    $('info').textContent='Chat unavailable. Check your private link.';
    return false;
  } finally {busy=false;finish();}
}
async function send(text,version,quick=false) {
  if (!text||$('text').disabled) return;
  $('text').disabled=$('submit').disabled=true;
  for (const b of $('choices').children) b.disabled=true;
  const ok=await update(text,version);
  if (ok&&!quick) $('text').value='';
  $('text').disabled=$('submit').disabled=false;
  for (const b of $('choices').children) b.disabled=false;
  if (!quick) $('text').focus();
}
$('chatbox').onsubmit=e=>{e.preventDefault();send($('text').value.trim(),count);};
$('feed').onclick=async e=>{
  const b=e.target.closest('[data-pay]');
  if (!b||b.disabled) return;
  b.disabled=true;
  await update(undefined,undefined,{payment:b.dataset.pay,version:b.dataset.version});
  b.disabled=false;
};
update();
setInterval(()=>{if (!document.hidden) update();},3000);
document.addEventListener('visibilitychange',()=>{if (!document.hidden) update();});
