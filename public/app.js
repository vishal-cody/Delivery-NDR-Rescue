import {showPanel} from './panels.js';
import {steps,quickChoices,inspectorTabs,copilotPanel,decisionDialog,stateLabel} from './studio.js';
import {checkoutCard} from './checkout.js';
import {createPlayer,transcript,playbackTools} from './playback.js';
import {createCallRoom} from './call.js';
const $=id=>document.getElementById(id);
const paths={
  play:'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0M10 8l6 4-6 4z',
  forward:'M4 12h16m-6-6 6 6-6 6',
  wallet:'M4 7h16v12H4zM4 7l12-4v4m4 5h-6v3h6',
  spark:'M11 3q0 8 8 9-8 1-8 9-1-8-9-9 8-1 9-9M19 2v5m-2.5-2.5h5M19 17v4m-2-2h4',
  phone:'M4 3h4l2 5-3 2q3 5 7 7l2-3 5 2v4q0 2-3 1Q5 17 3 6q-1-3 1-3z',
  lab:'M9 3h6m-5 0v7l-6 9q0 2 2 2h12q2 0 2-2l-6-9V3M8 14h8',
  rank:'M3 5h11M3 11h8M3 17h4M17 20V7m-4 4 4-4 4 4',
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
  suspect:'Unreviewed discrepancy',locked:'Payment locked',required:'Advance required',paidDemo:'Demo paid',repeat:'Repeat failure',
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
let source='simulate',inspector='Shipment',transition=0;
const player=createPlayer($('feed'),api);
let callCase;
const callRoom=createCallRoom($('call-room'),{api,esc,icon,label,review(id) {
  tab='All';filters={};$('query').value='';choose(id);
  inspector='Timeline';location.hash='inbox';
}});
function toast(text) {
  $('toast').textContent=text; $('toast').hidden=false;
  clearTimeout(toastTimer); toastTimer=setTimeout(()=>$('toast').hidden=true,4000);
}
async function api(path,data,retried=false,signal) {
  const res=await fetch('/api/'+path,{signal,headers:{Authorization:'Bearer '+(sessionStorage.token||''),'Content-Type':'application/json','X-Relay-Client':'desk'},
    ...(data?{method:'POST',body:JSON.stringify(data),keepalive:path.endsWith('/call')&&data.action==='end'}:{})});
  if (!res.headers.get('content-type')?.includes('application/json'))
    throw new Error('The API is starting or temporarily unavailable. Please wait for the desk to reconnect.');
  const obj=await res.json();
  if (res.status===401 && obj.preview && path==='desk' && !retried) {
    const room=await api('preview',{});
    sessionStorage.token=room.token;
    if (selected) {choose(null);document.body.classList.remove('focused');}
    return api(path,null,true);
  }
  if (res.status===401 && !$('modal').open) account(true);
  if (!res.ok) throw Object.assign(new Error(obj.error),{status:res.status});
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
  if (location.hostname.endsWith('.vercel.app')) {
    modal('Demo profile',`<p>Use the Render desk for operator access. This simulation is private to this session.</p><label>Operator name<input name="owner" required maxlength="50" value="${esc(name())}"></label>`,'Save',data=>{
      sessionStorage.operator=data.owner;
      $('account').textContent=name().slice(0,2).toUpperCase();refresh();
    },()=>{sessionStorage.clear();location.reload();});
    return;
  }
  modal(login?'Sign in to the desk':'Desk profile',`${session?.preview?'<p>You are using a private simulation. It expires after 30 minutes of inactivity or a server restart. Enter an operator token to switch to the protected workspace.</p>':''}<label>Operator name<input name="owner" required maxlength="50" value="${esc(name())}"></label><label>Access token<input type="password" name="token" placeholder="${login?'Required':'Leave blank to keep current session'}"></label>`,'Continue',data=>{
    sessionStorage.operator=data.owner;
    if (data.token && data.token!==sessionStorage.token) {
      sessionStorage.token=data.token;location.reload();return;
    }
    $('account').textContent=name().slice(0,2).toUpperCase(); refresh();
  },()=>{sessionStorage.clear();location.reload();});
}
$('account').textContent=name().slice(0,2).toUpperCase();
$('account').onclick=()=>account();
async function startSimulation(data) {
  const row=await api('demo',data);
  tab='All';filters={};$('query').value='';source='simulate';
  choose(row.id);
  if (['mismatch','gemini','courier'].includes(data.scenario)) inspector='Copilot';
  location.hash='inbox';
  await refresh();
  if (!current) await load();
  window.scrollTo(0,0);
}
$('create').onclick=()=>modal('New simulation',select('reason','Why did the attempt fail?',reasons)+
  select('lang','Preferred language',langs)+
  select('brand','Brand',Object.keys(session.brands).filter(s=>s!=='default'))+
  select('attempt','Failed attempt number',[1,2,3])+
  '<label class="tick"><input type="checkbox" name="drop">Lose the first write response</label><label class="tick"><input type="checkbox" name="pause">Fail the first verification read</label><p>Use a new simulated shipment. No courier is contacted.</p>','Start chat',async d=>{
    await startSimulation({...d,attempt:Number(d.attempt),drop:!!d.drop,pause:!!d.pause});
  });
$('filter').onclick=()=>modal('Filter conversations',
  select('brand','Brand',[...new Set(session.rows.map(r=>r.brand))].sort(),true)+select('reason','Failure reason',reasons,true)+
  select('lang','Language',langs,true)+select('state','Status',['waiting','active','confirm','review','human','resolved','closed','stopped','syncing'],true)+
  select('signal','Investigation',['suspect','repeat','locked','required','paidDemo'],true)+select('risk','Risk indicator',['Standard','Watch','Review'],true),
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
let ranked=sessionStorage.order==='priority';
$('rank').onclick=()=>{
  ranked=!ranked; sessionStorage.order=ranked?'priority':'recent';
  visible=80;renderList();$('list').scrollTop=0;
  toast(ranked?'Urgent cases first · each row shows why':'Most recently updated first');
};
function renderList() {
  if (!session) return;
  $('rank').classList.toggle('applied',ranked);
  $('rank').setAttribute('aria-pressed',String(ranked));
  const search=$('query').value.toLowerCase().trim();
  const all=session.rows.filter(r=>[r.awb,r.brand,r.city].some(v=>v.toLowerCase().includes(search)) &&
    Object.entries(filters).every(([k,v])=>!v||(k==='signal'?(v==='repeat'?r.attempt>1:r[v]):r[k]===v)));
  $('filter').classList.toggle('applied',Object.values(filters).some(Boolean));
  const groups={'All':all,'Needs desk':all.filter(r=>r.sync||r.suspect||['review','human'].includes(r.state)),
    'Open':all.filter(r=>['active','waiting','confirm'].includes(r.state)),'Done':all.filter(r=>['closed','stopped','resolved'].includes(r.state))};
  const rows=groups[tab];
  if (ranked) rows.sort((a,b)=>b.priority-a.priority || (a.due||Infinity)-(b.due||Infinity) || b.updated-a.updated);
  $('count').textContent=rows.length;
  $('tabs').innerHTML=Object.keys(groups).map(label=>`<button data-tab="${label}" class="${tab===label?'on':''}">${label}${label==='Needs desk'?' '+groups[label].length:''}</button>`).join('');
  const html=rows.slice(0,visible).map(c=>`<button class="row ${selected===c.id?'selected':''}" data-id="${c.id}">
      <div class="between"><b>${esc(c.brand)}</b><small>${ago(c.updated)}</small></div>
      <div class="ref">${esc(c.awb)} · ${esc(c.city)}${c.attempt>1?' · Try '+c.attempt:''}${c.locked?'<span class="lock-tag">Locked</span>':''}</div>
      <div class="between"><span>${label[c.reason]}</span>${badge(c)}</div>
      ${c.priority>=3||ranked&&c.priority?`<div class="why rank${c.priority}">${esc(c.why)}</div>`:''}
    </button>`).join('')+(rows.length>visible?'<button id="more">Load more</button>':'')||'<div class="empty">No matching conversations</div>';
  if (html!==prevList) {$('list').innerHTML=html;prevList=html;}
}
$('tabs').onclick=e=>{const t=e.target.closest('[data-tab]');if(t){tab=t.dataset.tab;visible=80;renderList();}};
$('query').oninput=()=>{visible=80;renderList();};
function choose(id) {
  player.stop();inspector='Shipment';transition++;
  selected=id;current=null;last='';source='simulate';
  document.body.classList.add('focused');
  $('composer').replaceChildren();
  $('feed').replaceChildren();
  $('feed')._view=null;
  $('details').replaceChildren();
  $('threadhead').replaceChildren();
  prevHead='';
}
$('list').onclick=e=>{
  const row=e.target.closest('[data-id]');
  if (row) {choose(row.dataset.id);renderList();load().catch(err=>toast(err.message));}
  if (e.target.id==='more') {visible+=80;renderList();}
};
function phonePanel(c) {
  const v=c.voice;
  if (!v?.active) return '';
  const confirm=v.stage==='confirm';
  const options=confirm?[['1','Confirm'],['2','Change']]:
    [...(v.retry?[['1','Morning'],['2','Afternoon'],['3','Evening']]:[]),...(v.returns?[['4','Return']]:[])];
  options.push(['0','Ask desk'],['9','Opt out']);
  const demo=v.mode==='demo';
  return `<div class="phonepanel"><div class="between"><b>${icon('phone')}${demo?'Voice simulator':'Outbound reminder'}</b>
    ${demo?'<small>Keypad only</small>':'<small>In progress</small>'}</div>
    ${demo?playbackTools(c):''}${transcript(v,esc)}
    ${demo?`<div class="keypad">${options.map(([n,name])=>`<button data-digit="${n}"><b>${n}</b>${name}</button>`).join('')}</div>
      <small>Simulated call · No microphone or speech recognition. A chat reply ends the call.</small>`:''}</div>`;
}
function renderCase(c) {
  const human=c.state==='human', stopped=c.state==='stopped';
  const mine=human && c.owner===name();
  const head=`<div class="between top"><div class="identity"><button class="back iconbtn" data-action="back" aria-label="Back">${icon('back')}</button>
    <div class="monogram">${esc(c.brand.slice(0,2).toUpperCase())}</div><div><h2>${esc(c.brand)}</h2>
    <p>${esc(c.awb)} · ${label[c.lang]}</p></div></div>
    ${stopped?badge(c):mine?'<button data-action="resume">Release</button>':human?'<small>'+esc(c.owner)+'</small>':'<button data-action="take">'+icon('human')+'Take over</button>'}</div>`;
  if (head!==prevHead) {$('threadhead').innerHTML=head;prevHead=head;}
  const left=c.due-Date.now();
  const clock=c.due?(left<0?duration(-left)+' overdue':duration(left)+' left'):'';
  if ($('countdown')) $('countdown').textContent=clock;
  const body=JSON.stringify([c.messages,c.state,c.events,c.voice,c.talking,c.why,source,c.owner,name(),c.payment,c.copilot,c.choices,inspector]);
  if (last===body) return;
  last=body;
  const scroll=$('details').scrollTop;
  const feed=$('feed');
  const canSim=session.demo && !stopped;
  const sim=canSim && (!mine||source==='simulate');
  const before=feed.scrollTop,follow=feed.scrollHeight-before-feed.clientHeight<65||!feed.childElementCount||busy;
  const firstStep=!!session.scenarios?.find(s=>s.id===c.scenario&&s.turn)&&c.messages.length===1;
  const content=`<div class="dayline">${stamp(c.created)} · IST</div>`+c.messages.map(m=>
    `<div class="talk ${m.sender}"><div class="by">${({customer:'Customer',ops:'Support desk',agent:'Relay AI'})[m.sender]} <small>${time(m.at)}</small></div><div class="bubble">${esc(m.text)}</div></div>`).join('')+
    (canSim?steps(c,session,esc,icon):'')+phonePanel(c)+
    (sim&&!firstStep?checkoutCard(c.payment,'en')+quickChoices(c,esc):'')+
    (c.suspect&&!stopped&&(inspector!=='Copilot'||innerWidth<=960)?'<button class="flag-action" data-inspector="Copilot">Review possible discrepancy →</button>':'')+
    (c.state==='review'&&c.operations.some(o=>o.phase==='unverified')?'<button data-action="reconcile" class="recheck">Recheck TMS</button>':'');
  if (feed._view!==content) {feed.innerHTML=content;feed._view=content;}
  player.sync(c);
  const panel=`<div class="between controls">${canSim?`<button class="mode ${sim?'on':''}" data-action="simulate">Simulate customer</button>`:''}
    ${mine?`<button class="mode ${sim?'':'on'}" data-action="reply">Desk reply</button><button data-action="close">Close case</button>`:''}
    ${canSim&&c.mayTalk?`<button data-action="call">${icon('phone')}Talk to AI</button>`:''}
    ${canSim&&c.mayCall?`<button data-action="voice-demo">${icon('phone')}Try voice</button>`:''}
    ${!stopped?`<a target="_blank" rel="noopener" href="/chat.html#${c.id}/${c.ticket}">Open chat ${icon('open')}</a>`:''}</div>`;
  const draft=$('message')?.value||'',focused=$('message')===document.activeElement;
  $('composer').innerHTML=panel+((sim||mine)?`<form class="entry" id="entry">
    <input id="message" aria-label="Message" maxlength="1500" required placeholder="${sim?'Reply as the customer…':'Reply as the desk…'}" autocomplete="off">
    <button class="primary" aria-label="Send">${icon('send')}</button></form>`:`<p>${stopped?'Opt-out active. Outbound messages are blocked.':human?'Managed by '+esc(c.owner):'Take over to send a manual reply.'}</p>`);
  if ($('entry')) {
    $('message').value=draft;
    if (focused) $('message').focus({preventScroll:true});
    $('entry').onsubmit=e=>{
      e.preventDefault();
      const text=$('message').value.trim();
      if (text) act(sim?'simulate':'send',text);
    };
  }
  feed.scrollTop=follow?feed.scrollHeight:before;
  if (follow&&firstStep&&feed.querySelector('.guide')) feed.scrollTop=Math.max(0,feed.scrollHeight-feed.clientHeight);
  const status=c.proposal?.action;
  const payload=c.proposal?.payload;
  const check=c.operations.some(o=>o.phase==='unverified');
  const shipment=`<section><div class="between"><h2>Shipment</h2>${badge(c)}</div>
    <dl>${[['Reason',label[c.reason]],['City',c.city],['Payment',c.mode+' · ₹'+Number(c.amount).toLocaleString('en-IN')],['Attempt',c.attempt+' · '+stamp(c.failed)+', '+time(c.failed)],
      ['First contact',duration(c.reach)],...(c.dispatchAt?[['Dispatch',stamp(c.dispatchAt)+' · '+time(c.dispatchAt)]]:[])].map(([k,v])=>`<dt>${k}</dt><dd>${esc(v)}</dd>`).join('')}${c.due?`<dt>2h target</dt><dd id="countdown">${clock}</dd>`:''}</dl>
    ${c.payment?`<button class="policy-jump" data-inspector="Copilot">${icon('wallet')}${esc(stateLabel(c))} ${icon('forward')}</button>`:''}
    ${c.priority>=2 && !(status&&c.why==='Awaiting confirmation')?`<div class="why detailwhy rank${c.priority}">${esc(c.why)}</div>`:''}
    ${c.voice?`<div class="voicestate">${icon('phone')}${c.voice.mode==='demo'?'Simulator':'Call'} · ${esc(({offered:'Waiting for answer',answered:'Answered in browser',missed:'No answer',menu:'Choosing action',confirm:'Confirming',ended:'Call ended',queued:'Request received',stop:'Opted out',desk:'Sent to desk'})[c.voice.stage])}</div>`:''}
    ${status?`<div class="proposal"><b>${icon('clock')}Awaiting confirmation</b><div>${label[status]}${payload.date?' · '+stamp(Date.parse(payload.date))+' · '+esc(payload.slot):''}</div></div>`:''}
    ${c.operations.map(o=>`<div class="proposal ${o.phase}"><b>${icon(o.phase==='verified'?'check':'clock')}${label[o.action]} · ${esc(o.phase)}</b>
      <div>${esc(o.date?o.date+' · '+o.slot:o.receipt||'TMS')} · ${o.key}</div></div>`).join('')}
    ${c.disputed?`<div class="proposal unverified"><b>Dispatch review</b>
      <div>Check the saved slot and the customer's last confirmation. Ask dispatch to hold or correct the run. Record the response with the desk. A second booking is blocked.</div></div>`:''}
    ${c.inspection?`<div class="proposal ${c.inspection.result==='matched'?'verified':'unverified'}">
      <b>${esc(({matched:'Matches request',different:'Details changed',unavailable:'Check unavailable'})[c.inspection.result])} · ${time(c.inspection.at)}</b>
      <div>${esc(c.inspection.status?.replaceAll('_',' ')||'Try again later')}${c.inspection.date?' · '+esc(c.inspection.date)+' · '+esc(c.inspection.slot):''}</div></div>`:''}
    ${c.operations.some(o=>o.action!=='opt_out')?'<button class="inspect" data-action="inspect">Check status only</button>':''}
    ${check&&!human?'<button data-action="reconcile">Recheck TMS</button>':''}</section>`;
  const timeline=`<section><h2>Activity timeline</h2><ol>${[...c.events].reverse().map(({at,label})=>`<li><span>${esc(label.replaceAll('_',' '))}</span><small title="${stamp(at)}">${time(at)}</small></li>`).join('')}</ol></section>`;
  $('details').innerHTML=inspectorTabs(inspector,c)+(inspector==='Copilot'?copilotPanel(c,mine,{time,icon,esc}):inspector==='Timeline'?timeline:shipment+timeline);
  $('details').scrollTop=scroll;
}
async function act(command,text,data={}) {
  if (busy) return;
  busy=true;
  const id=selected;
  transition++;player.stop();
  const button=document.querySelector('[data-action="example"]');
  if (button&&command==='example') {button.disabled=true;button.textContent='Reading reply…';}
  const entry=$('message');
  if (entry) entry.disabled=true;
  try {
    const payload=['decision','checkout'].includes(command)?{command,owner:name(),...data}:
      {command,text,owner:name(),step:current?.voice?.step,revision:current?.messages.length};
    const c=await api('cases/'+id,payload);
    if (selected!==id) return;
    if (command==='take') source='reply';
    if (c.suspect&&!current?.suspect) inspector='Copilot';
    if (c.operations.length&&command!=='take'&&command!=='decision') inspector='Shipment';
    if (entry && ['send','simulate'].includes(command)) entry.value='';
    current=c;renderCase(c);
    if (command==='voice-invite'&&view==='inbox'&&c.voice?.stage==='offered') {
      callCase=c;location.hash='call';
    }
    if (text&&command!=='voice-key') $('message')?.focus();
  } catch (err) {if (button) {button.disabled=false;button.textContent='Retry example';}toast(err.message);}
  finally {busy=false;if (entry) entry.disabled=false;refresh();}
}
$('desk').addEventListener('click',e=>{
  const target=e.target.closest('button')?.dataset;
  if (target?.audio) return player.control(target.audio,current);
  if (target?.pay) return act('checkout',null,{action:target.pay,version:target.version});
  if (target?.choice!==undefined) return act('simulate',current.choices[target.choice].text);
  if (target?.decision) return decisionDialog(target.decision,current,modal,p=>act('decision',null,p));
  if (target?.inspector) {
    inspector=target.inspector;renderCase(current);$('details').scrollTop=0;
    if (innerWidth<=960) $('details').scrollIntoView({block:'start'});
    return;
  }
  const cmd=e.target.closest('[data-action]')?.dataset.action;
  const digit=e.target.closest('[data-digit]')?.dataset.digit;
  if (digit) return act('voice-key',digit);
  if (cmd==='call'&&current?.mayTalk) {callCase=current;location.hash='call';return;}
  if (cmd==='back') {player.stop();document.body.classList.remove('focused');}
  else if (cmd==='simulate'||cmd==='reply') {
    source=cmd; if ($('message')) $('message').value='';renderCase(current);
  } else if (cmd) act(cmd);
});
const views={
  call:['AI delivery call','Speak with the delivery assistant in a private simulation.'],
  scenarios:['Try scenarios','Explore synthetic cases in your own workspace.'],
  inbox:['Delivery desk','Manage failed deliveries and track recovery.'],
  insights:['Recovery insights','All cases in this workspace · verified TMS outcomes'],
  policies:['Brand policies','Configure customer contact rules by brand.'],
  ledger:['Write log','Review TMS receipts, verify retries and investigate uncertain writes.'],
  lab:['Evaluation lab','Test conversations against the same agent that runs the desk.']
};
function page() {
  if (!Object.hasOwn(views,view)) view='inbox';
  document.querySelectorAll('nav a').forEach(a=>{
    const active=a.dataset.view===view;
    a.classList.toggle('on',active);
    if (active) a.setAttribute('aria-current','page'); else a.removeAttribute('aria-current');
  });
  $('desk').hidden=view!=='inbox';
  $('extra').hidden=['call','inbox'].includes(view);
  $('call-room').hidden=view!=='call'||!session;
  if (view!=='call') callRoom.leave();
  $('stats').hidden=!['inbox','insights'].includes(view);
  $('title').textContent=views[view][0];
  $('sub').textContent=views[view][1];
  document.title='Relay · '+views[view][0];
  if (!session) return;
  $('create').hidden=!['inbox','scenarios'].includes(view)||!session.demo;
  $('talk-ai').hidden=!['inbox','scenarios'].includes(view)||!session.demo;
  $('explore').hidden=view==='scenarios'||!session.demo||!session.scenarios?.length;
  if (view==='call') {callRoom.show(session,callCase);callCase=null;return;}
  showPanel(view,{session,api,modal,toast,esc,label,time,stamp,duration,refresh,icon,startSimulation,open:id=>{
    tab='All';filters={};$('query').value='';choose(id);location.hash='inbox';
  }});
}
async function load() {
  if (!selected || busy) return;
  const id=selected,generation=transition;
  const c=await api('cases/'+id);
  if (selected===id && !busy&&generation===transition) {current=c;renderCase(c);}
}
let polling=false;
setTimeout(()=>{
  if (!session) $('connectionNote').textContent='The free Render server can take about a minute to wake up. Keep this tab open.';
},3000);
async function refresh() {
  // Active calls already watch the individual case for STOP and takeover.
  // Avoid redrawing the whole inbox behind the microphone on mobile.
  if (polling || busy || view==='call'&&callRoom.active) return;
  polling=true;
  try {
    session=await api('desk');
    document.body.classList.remove('connecting');
    $('sync').textContent=session.preview?'Private demo':session.demo?'Simulation':session.health.status;
    $('sync').className=session.demo?'demo':'';
    selected??=session.rows[0]?.id;
    renderStats(session.stats);page();renderList();
    if (view==='inbox' && selected) await load();
    if (!selected) {
      $('feed').innerHTML='<div class="empty">Waiting for open NDRs from the transport system.</div>';
      $('details').innerHTML='<div class="empty">Select a shipment to see its timeline.</div>';
    }
  } catch(err){
    $('sync').textContent='Offline';
    if (!session) {
      $('connectionTitle').textContent='Waiting for the delivery desk';
      $('connectionNote').textContent='Reconnecting automatically. '+err.message;
    } else if (!$('modal').open) toast(err.message);
  }
  finally {polling=false;}
}
window.onhashchange=()=>{player.stop();view=location.hash.slice(1)||'inbox';page();window.scrollTo(0,0);refresh();};
page();refresh();setInterval(()=>{if (!document.hidden && !$('modal').open) refresh();},4000);
