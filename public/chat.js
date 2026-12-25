const $=id=>document.getElementById(id);
const [id,ticket]=location.hash.slice(1).split('/');
let count=-1,busy=false;
async function update(text) {
  if (busy && !text) return;
  if (busy) {await busy;return update(text);}
  let finish;
  busy=new Promise(resolve=>{finish=resolve;});
  try {
    const res=await fetch('/api/chat',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({id,ticket,text})});
    if (!res.ok) throw new Error();
    const c=await res.json();
    if (text) $('text').value='';
    $('info').textContent=c.brand+' · '+c.awb;
    if (c.messages.length!==count) {
      const feed=$('feed');
      feed.replaceChildren();
      for (const m of c.messages) {
        const el=document.createElement('div');
        el.className='bubble '+(m.sender==='customer'?'mine':'');
        el.textContent=m.text;
        const when=document.createElement('small');
        when.textContent=(m.sender==='ops'?'Support · ':'')+new Date(m.at).toLocaleTimeString('en-IN',{hour:'2-digit',minute:'2-digit'});
        el.append(when); feed.append(el);
      }
      count=c.messages.length; feed.scrollTop=feed.scrollHeight;
    }
    if (c.state==='stopped') {
      $('chatbox').hidden=true;
      $('hint').textContent='Messages disabled';
    }
  } catch {$('info').textContent='Chat unavailable. Check your private link.';}
  finally {busy=false;finish();}
}
$('chatbox').onsubmit=async e=>{
  e.preventDefault();
  if (!$('text').value.trim()) return;
  $('text').disabled=true;
  await update($('text').value);
  $('text').disabled=false; $('text').focus();
};
update();setInterval(()=>update(),2500);
