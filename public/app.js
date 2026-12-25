const $=id=>document.getElementById(id);
const paths={
  inbox:'M3 14l3-10h12l3 10v6H3z M3 14h5l2 3h4l2-3h5',
  chart:'M4 20V4M4 20h17M9 16v-5m5 5V6m5 10V9',
  shield:'M12 3L4 6v6q0 6 8 10 8-4 8-10V6z M8 12l3 3 5-6',
  search:'M17 10a7 7 0 1 0-14 0 7 7 0 0 0 14 0m-2 5 6 6',
  plus:'M5 12h14M12 5v14',
  filter:'M3 7h9m4 0h5M3 17h4m4 0h10 M16 7a2 2 0 1 1-4 0 2 2 0 1 1 4 0M11 17a2 2 0 1 1-4 0 2 2 0 1 1 4 0',
  chat:'M4 18V5h16v13H9l-5 3z M8 10h8m-8 4h5',
  check:'M21 12a9 9 0 1 1-4-7M8 11l4 4 9-10',
  clock:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 7v5l3 2',
  arrow:'M4 17l6-6 4 4 7-9m-7 0h7v7',
  send:'M3 4l18 8-18 8 3-8z M6 12h15',
  box:'M3 7l9-5 9 5v10l-9 5-9-5z M3 7l9 5 9-5M12 12v10M7 5l9 5',
  open:'M13 4h7v7m0-7L9 15M9 5H4v15h15v-5',
  human:'M16 8a4 4 0 1 1-8 0 4 4 0 0 1 8 0M4 20q1-6 8-6t8 6',
  back:'M20 12H4m7 7-7-7 7-7'
};
const icon=name=>`<svg aria-hidden="true" viewBox="0 0 24 24"><path d="${paths[name]}"/></svg>`;
document.querySelectorAll('[data-icon]').forEach(e=>e.innerHTML=icon(e.dataset.icon));
const esc=s=>String(s??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#39;');
const label={
  CUSTOMER_NOT_REACHABLE:'Unreachable',ADDRESS_ISSUE:'Address issue',CUSTOMER_REFUSED:'Refused delivery',
  FUTURE_DELIVERY_REQUESTED:'Later delivery',COD_NOT_READY:'Cash unavailable',
  en:'English',hi:'Hindi',ta:'Tamil',hinglish:'Hinglish',
  confirm:'Confirming',active:'In progress',waiting:'Awaiting reply',review:'Needs review',human:'With desk',
  stopped:'Opted out',closed:'Closed',resolved:'Resolved',syncing:'Syncing',
  reattempt:'Reattempt',prepaid:'Prepaid link',rto:'Return',address_update:'Address update',opt_out:'Opt-out'
};
const reasons=Object.keys(label).slice(0,5);
const langs=['en','hi','hinglish','ta'];
const time=t=>new Date(t).toLocaleTimeString('en-IN',{hour:'2-digit',minute:'2-digit',timeZone:'Asia/Kolkata'});
const stamp=t=>new Date(t).toLocaleDateString('en-GB',{day:'numeric',month:'short',timeZone:'Asia/Kolkata'});
const duration=ms=>ms==null?'—':ms<60000?Math.max(0,Math.round(ms/1000))+'s':ms<3600000?Math.round(ms/60000)+'m':(ms/3600000).toFixed(1)+'h';
const ago=t=>Date.now()-t<60000?'now':duration(Date.now()-t)+' ago';
const badge=c=>`<span class="badge ${c.state}">${label[c.state]}</span>`;
const name=()=>sessionStorage.operator||'Ops desk';
let session, selected, current, tab='All', filters={}, visible=80, last='', busy=false, toastTimer, prevList='', prevHead='';
let view=location.hash.slice(1)||'inbox';
let source='simulate';
function toast(text) {
  $('toast').textContent=text; $('toast').hidden=false;
  clearTimeout(toastTimer); toastTimer=setTimeout(()=>$('toast').hidden=true,4000);
}
async function api(path,data) {
  const res=await fetch('/api/'+path,{headers:{Authorization:'Bearer '+(sessionStorage.token||''),'Content-Type':'application/json'},
    ...(data?{method:'POST',body:JSON.stringify(data)}:{})});
  const obj=await res.json();
  if (res.status===401 && !$('modal').open) account(true);
  if (!res.ok) throw new Error(obj.error);
  return obj;
}
function modal(title,html,submit,done,clear) {
  $('form').innerHTML=`<div class="between"><h2>${title}</h2><button type="button" class="close" aria-label="Close">×</button></div>${html}<div class="actions">${clear?'<button type="button" id="clear">Reset</button>':''}<button class="primary">${submit}</button></div>`;
  $('form').querySelector('.close').onclick=()=>$('modal').close();
  if (clear) $('clear').onclick=()=>{$('modal').close();clear();};
  $('form').onsubmit=async e=>{
    e.preventDefault();
    const data=Object.fromEntries(new FormData(e.target));
    $('modal').close();
    try {await done(data);} catch(err){toast(err.message);}
  };
  $('modal').showModal();
}
function select(key,title,choices,all=false) {
  return `<label>${title}<select name="${key}">${all?'<option value="">Any</option>':''}${choices.map(v=>`<option value="${esc(v)}" ${filters[key]===v&&all?'selected':''}>${esc(label[v]||v)}</option>`).join('')}</select></label>`;
}
function account(login=false) {
  modal(login?'Sign in to the desk':'Desk profile',`<label>Operator name<input name="owner" required maxlength="50" value="${esc(name())}"></label><label>Access token<input type="password" name="token" placeholder="${login?'Required':'Leave blank to keep current session'}"></label>`,'Continue',data=>{
    sessionStorage.operator=data.owner;
    if (data.token) sessionStorage.token=data.token;
    $('account').textContent=name().slice(0,2).toUpperCase(); refresh();
  },()=>{sessionStorage.clear();location.reload();});
}
$('account').textContent=name().slice(0,2).toUpperCase();
$('account').onclick=()=>account();
$('create').onclick=()=>modal('New simulation',select('reason','Why did the attempt fail?',reasons)+
  select('lang','Preferred language',langs)+
  '<label class="tick"><input type="checkbox" name="drop">Lose the first write response</label><p>Use a new simulated shipment. No courier is contacted.</p>','Start chat',async d=>{
    const row=await api('demo',{...d,drop:!!d.drop});
    tab='All';filters={};$('query').value='';source='simulate';
    choose(row.id); location.hash='inbox'; await refresh();
  });
$('filter').onclick=()=>modal('Filter conversations',
  select('brand','Brand',[...new Set(session.rows.map(r=>r.brand))].sort(),true)+select('reason','Failure reason',reasons,true)+
  select('lang','Language',langs,true)+select('state','Status',['waiting','active','confirm','review','human','resolved','closed','stopped','syncing'],true),
  'Apply filters',d=>{filters=d;renderList();},()=>{filters={};$('query').value='';tab='All';renderList();});
function renderStats(s) {
  const cards=[
    ['chat','Contacted',s.contacted.toLocaleString('en-IN'),s.replied+' replied'],
    ['check','Resolved',s.resolved,s.returned+' returns'],
    ['arrow','Rescued',s.rescuePct.toFixed(1)+'%',s.rescued+' of '+s.contacted+' contacted'],
    ['clock','Median resolution',duration(s.median),'Target under 2h']
  ];
  $('stats').innerHTML=cards.map(([i,k,v,h])=>`<div class="stat"><span class="symbol ${i}">${icon(i)}</span><div><p>${k}</p><div class="metric"><strong>${v}</strong><small>${h}</small></div></div></div>`).join('');
}
function renderList() {
  const search=$('query').value.toLowerCase().trim();
  const all=session.rows.filter(r=>[r.awb,r.brand,r.city].some(v=>v.toLowerCase().includes(search)) &&
    Object.entries(filters).every(([k,v])=>!v||r[k]===v));
  $('filter').classList.toggle('applied',Object.values(filters).some(Boolean));
  const groups={'All':all,'Needs desk':all.filter(r=>r.sync||['review','human'].includes(r.state)),
    'Open':all.filter(r=>['active','waiting','confirm'].includes(r.state)),'Done':all.filter(r=>['closed','stopped','resolved'].includes(r.state))};
  const rows=groups[tab];
  $('count').textContent=rows.length;
  $('tabs').innerHTML=Object.keys(groups).map(label=>`<button data-tab="${label}" class="${tab===label?'on':''}">${label}${label==='Needs desk'?' '+groups[label].length:''}</button>`).join('');
  const html=rows.slice(0,visible).map(c=>`<button class="row ${selected===c.id?'selected':''}" data-id="${c.id}">
      <div class="between"><b>${esc(c.brand)}</b><small>${ago(c.updated)}</small></div>
      <div class="ref">${esc(c.awb)} · ${esc(c.city)}</div>
      <div class="between"><span>${label[c.reason]}</span>${badge(c)}</div>
    </button>`).join('')+(rows.length>visible?'<button id="more">Load more</button>':'')||'<div class="empty">No matching conversations</div>';
  if (html!==prevList) {$('list').innerHTML=html;prevList=html;}
}
$('tabs').onclick=e=>{const t=e.target.closest('[data-tab]');if(t){tab=t.dataset.tab;visible=80;renderList();}};
$('query').oninput=()=>{visible=80;renderList();};
function choose(id) {
  selected=id;current=null;last='';source='simulate';
  document.body.classList.add('focused');
  $('composer').replaceChildren();
  $('feed').replaceChildren();
  $('details').replaceChildren();
  $('threadhead').replaceChildren();
  prevHead='';
}
$('list').onclick=e=>{
  const row=e.target.closest('[data-id]');
  if (row) {choose(row.dataset.id);renderList();load().catch(err=>toast(err.message));}
  if (e.target.id==='more') {visible+=80;renderList();}
};
function renderCase(c) {
  const human=c.state==='human', stopped=c.state==='stopped';
  const mine=human && c.owner===name();
  const head=`<div class="between top"><div class="identity"><button class="back iconbtn" data-action="back" aria-label="Back">${icon('back')}</button>
    <div class="monogram">${esc(c.brand.slice(0,2).toUpperCase())}</div><div><h2>${esc(c.brand)}</h2>
    <p>${esc(c.awb)} · ${label[c.lang]}</p></div></div>
    ${stopped?badge(c):mine?'<button data-action="resume">Release</button>':human?'<small>'+esc(c.owner)+'</small>':'<button data-action="take">'+icon('human')+'Take over</button>'}</div>`;
  if (head!==prevHead) {$('threadhead').innerHTML=head;prevHead=head;}
  const body=JSON.stringify([c.messages,c.state,c.events,source,c.owner,name()]);
  if (last===body) return;
  last=body;
  const scroll=$('details').scrollTop;
  const feed=$('feed');
  feed.innerHTML=`<div class="dayline">${stamp(c.created)} · IST</div>`+c.messages.map(m=>
    `<div class="talk ${m.sender}"><div class="by">${({customer:'Customer',ops:'Support desk',agent:'Relay AI'})[m.sender]} <small>${time(m.at)}</small></div><div class="bubble">${esc(m.text)}</div></div>`).join('');
  feed.scrollTop=feed.scrollHeight;
  const canSim=session.demo && !stopped;
  const sim=canSim && (!mine||source==='simulate');
  const panel=`<div class="between controls">${canSim?`<button class="mode ${sim?'on':''}" data-action="simulate">Simulate customer</button>`:''}
    ${mine?`<button class="mode ${sim?'':'on'}" data-action="reply">Desk reply</button><button data-action="close">Close case</button>`:''}
    ${!stopped?`<a target="_blank" rel="noopener" href="/chat.html#${c.id}/${c.ticket}">Open chat ${icon('open')}</a>`:''}</div>`;
  const draft=$('message')?.value||'';
  $('composer').innerHTML=panel+((sim||mine)?`<form class="entry" id="entry">
    <input id="message" aria-label="Message" maxlength="1500" required placeholder="${sim?'Reply as the customer…':'Reply as the desk…'}" autocomplete="off">
    <button class="primary" aria-label="Send">${icon('send')}</button></form>`:`<p>${stopped?'Opt-out active. Outbound messages are blocked.':human?'Managed by '+esc(c.owner):'Take over to send a manual reply.'}</p>`);
  if ($('entry')) {
    $('message').value=draft;
    $('entry').onsubmit=e=>{
      e.preventDefault();
      const text=$('message').value.trim();
      if (text) act(sim?'simulate':'send',text);
    };
  }
  feed.scrollTop=feed.scrollHeight;
  const status=c.proposal?.action;
  const payload=c.proposal?.payload;
  const check=c.operations.some(o=>o.phase==='unverified');
  $('details').innerHTML=`<section><div class="between"><h2>Shipment</h2>${badge(c)}</div>
    <dl>${[['Reason',label[c.reason]],['City',c.city],['Payment',c.mode+' · ₹'+Number(c.amount).toLocaleString('en-IN')],['Attempt',c.attempt+' · '+stamp(c.failed)+', '+time(c.failed)]].map(([k,v])=>`<dt>${k}</dt><dd>${esc(v)}</dd>`).join('')}</dl>
    ${status?`<div class="proposal"><b>${icon('clock')}Awaiting confirmation</b><div>${label[status]}${payload.date?' · '+stamp(Date.parse(payload.date))+' · '+esc(payload.slot):''}</div></div>`:''}
    ${c.operations.map(o=>`<div class="proposal ${o.phase}"><b>${icon(o.phase==='verified'?'check':'clock')}${label[o.action]} · ${esc(o.phase)}</b>
      <div>${esc(o.date?o.date+' · '+o.slot:o.receipt||'TMS')} · ${o.key}</div></div>`).join('')}
    ${check?'<button data-action="reconcile">Recheck TMS</button>':''}</section>
    <section><h2>Activity timeline</h2><ol>${[...c.events].reverse().map(({at,label},i)=>`<li><span>${esc(label.replaceAll('_',' '))}</span><small title="${stamp(at)}">${time(at)}</small></li>`).join('')}</ol></section>`;
  $('details').scrollTop=scroll;
}
async function act(command,text) {
  if (busy) return;
  busy=true;
  const id=selected;
  const entry=$('message');
  if (entry) entry.disabled=true;
  try {
    const c=await api('cases/'+id,{command,text,owner:name()});
    if (selected!==id) return;
    if (command==='take') source='reply';
    if (entry) entry.value='';
    current=c;renderCase(c);
    if (text) $('message')?.focus();
  } catch (err) {toast(err.message);}
  finally {busy=false;if (entry) entry.disabled=false;refresh();}
}
$('desk').addEventListener('click',e=>{
  const cmd=e.target.closest('[data-action]')?.dataset.action;
  if (cmd==='back') document.body.classList.remove('focused');
  else if (cmd==='simulate'||cmd==='reply') {
    source=cmd; if ($('message')) $('message').value='';renderCase(current);
  } else if (cmd) act(cmd);
});
let assumptions=JSON.parse(sessionStorage.costs||'null');
function costScenario(s) {
  const values=assumptions||{message:0.30,desk:12,fixed:0};
  const total=values.message*s.sent+values.desk*s.taken+values.fixed;
  const estimate=s.rescued?'₹'+(total/s.rescued).toFixed(2):'—';
  const configured=!assumptions&&s.cost!==null;
  return '<h2>Cost per verified rescue</h2><h1>'+(configured?'₹'+s.cost.toFixed(2):estimate)+'</h1>'+
    '<p>'+(configured?'Configured operating rates':('Illustrative estimate · ₹'+values.message+' per message · ₹'+values.desk+' per takeover · ₹'+values.fixed+' fixed'))+'</p>'+
    '<p>'+s.sent+' outbound messages · '+s.taken+' desk takeovers · '+s.rescued+' verified rescues</p>'+
    '<p>Finance target under ₹10. Excludes freight savings.</p><br><button id="rates">Change assumptions</button>';
}
function editCosts() {
  const values=assumptions||{message:0.30,desk:12,fixed:0};
  const inputs=[['message','Outbound message'],['desk','Human takeover'],['fixed','Fixed costs for this cohort']].map(([key,title])=>
    '<label>'+title+' (₹)<input type="number" name="'+key+'" min="0" step="0.01" required value="'+Number(values[key])+'"></label>').join('');
  modal('Explore costs',inputs+'<p>Changes apply to this tab only.</p>','Calculate',d=>{
    assumptions={message:+d.message,desk:+d.desk,fixed:+d.fixed};
    sessionStorage.costs=JSON.stringify(assumptions);extras();
  },()=>{sessionStorage.removeItem('costs');assumptions=null;extras();});
}
function extras() {
  const s=session.stats;
  if (view==='insights') {
    const kpis=[['First message within 30 min',s.within,s.total],['Customer replied',s.replied,s.contacted],['Verified rescue',s.rescued,s.contacted],['Return confirmed',s.returned,s.contacted],['Human takeover',s.taken,s.total]];
    $('extra').innerHTML=`<article><h2>From failure to recovery</h2>${kpis.map(([k,a,b])=>`<div class="barrow"><div class="between">${k}<b>${a} / ${b}</b></div><progress max="${b||1}" value="${a}"></progress></div>`).join('')}</article>
      <article>${costScenario(s)}
      <h2>Verification</h2><p>${s.pending} shipments need a write check. A rescue counts a verified reattempt, address update or prepaid request. Final delivery and actual RTO require downstream courier scans.</p></article>`;
    $('rates').onclick=editCosts;
  } else if (view==='policies') {
    const cfg=session.brands;
    $('extra').innerHTML=`<article><h2>Brand settings</h2>${Object.entries(cfg).map(([key,v])=>{
      const p={...cfg.default,...v};
      return `<div class="policy"><b>${esc(key==='default'?'Default for all brands':key)}</b><p>${esc(p.tone)} · ${p.languages.map(l=>label[l]).join(', ')}</p><p>${p.actions.map(a=>label[a]).join(' · ')}</p></div>`;
    }).join('')}</article><article><h2>Delivery rules</h2><p>Available dates in India</p><p>${session.dates.join(' · ')}</p>
      <p>Morning, afternoon and evening slots. Sundays excluded.</p><h2>Contact policy</h2><p>One reminder, then the desk takes over. STOP blocks outbound messages across shipments. Operators cannot override an opt-out.</p><p>Phone numbers stay out of chat. Payment requests go through the transport system.</p></article>`;
  }
}
function page() {
  if (!['inbox','policies','insights'].includes(view)) view='inbox';
  document.querySelectorAll('nav a').forEach(a=>a.classList.toggle('on',a.dataset.view===view));
  $('desk').hidden=view!=='inbox';$('extra').hidden=view==='inbox';$('stats').hidden=view==='policies';
  $('title').textContent=({inbox:'Delivery desk',insights:'Recovery insights',policies:'Brand policies'})[view];
  $('sub').textContent=({inbox:'Manage failed deliveries and track recovery.',insights:'All cases in this workspace · verified TMS outcomes',policies:'Active permissions and customer contact rules.'})[view];
  if (session) {$('create').hidden=view!=='inbox'||!session.demo;extras();}
}
async function load() {
  if (!selected || busy) return;
  const id=selected;
  const c=await api('cases/'+id);
  if (selected===id && !busy) {current=c;renderCase(c);}
}
let polling=false;
async function refresh() {
  if (polling || busy) return;
  polling=true;
  try {
    session=await api('desk');
    $('sync').textContent=session.demo?'Simulation':session.health.status;
    $('sync').className=session.demo?'demo':'';
    selected??=session.rows[0]?.id;
    renderStats(session.stats);page();renderList();
    if (view==='inbox') await load();
  } catch(err){$('sync').textContent='Offline';if (!$('modal').open) toast(err.message);}
  finally {polling=false;}
}
window.onhashchange=()=>{view=location.hash.slice(1)||'inbox';page();refresh();};
page();refresh();setInterval(()=>{if (!document.hidden && !$('modal').open) refresh();},4000);
