const $=id=>document.getElementById(id);
const extra=$('extra');
const percent=(n,d)=>d?Number((n*100/d).toFixed(1))+'%':'—';
let running='',failure='',results={},selected='challenges',onlyFailures=false;
let operations=[],filter='all',shown=60,settings;
let showing='',lastHtml='';

function table(headers,rows,empty='No matching records') {
  return `<div class="scrolltable"><table><thead><tr>${headers.map(k=>'<th>'+k+'</th>').join('')}</tr></thead><tbody>${
    rows.length?rows.map(row=>'<tr>'+row.map(v=>'<td>'+v+'</td>').join('')+'</tr>').join(''):
      '<tr><td colspan="'+headers.length+'" class="empty">'+empty+'</td></tr>'
  }</tbody></table></div>`;
}
function tiles(data) {
  return `<div class="tiles">${data.map(([k,v,h])=>`<div><p>${k}</p><strong>${v}</strong><small>${h}</small></div>`).join('')}</div>`;
}

function breakdown(title,stats) {
  const {label,esc}=settings;
  const rows=Object.entries(stats).sort((a,b)=>b[1].total-a[1].total).map(([k,r])=>[
    esc(label[k]||k),r.total,r.replied,r.desk,`<b>${r.rescued}</b> <small>· ${percent(r.rescued,r.total)}</small>`
  ]);
  return `<article><h2>${title}</h2>${table(['Segment','NDRs','Replied','Desk','Rescued'],rows)}</article>`;
}

function assumptions(s) {
  return JSON.parse(sessionStorage.costs||'null')||
    (Object.values(s.rates).some(x=>x>0)?s.rates:{message:0.3,desk:12,fixed:0,model:0,voice:0});
}
function editCosts(s) {
  const values=assumptions(s);
  const inputs=[['message','Outbound message'],['desk','Human takeover'],['model','Model request'],['voice','Voice attempt'],['fixed','Fixed cost for this cohort']]
    .map(([k,title])=>`<label>${title} (₹)<input type="number" name="${k}" min="0" max="100000000" step="0.001" required value="${Number(values[k]||0)}"></label>`).join('');
  settings.modal('Explore costs',inputs+'<p>These assumptions apply to this tab only.</p>','Calculate',data=>{
    sessionStorage.costs=JSON.stringify(Object.fromEntries(Object.entries(data).map(([k,v])=>[k,Number(v)])));
    paint();
  },()=>{sessionStorage.removeItem('costs');paint();});
}
function insights() {
  const {session:{stats:s},duration,esc}=settings;
  const counts=[['First contact within 30 min',s.within,s.eligible],['Customer replied',s.replied,s.contacted],
    ['Verified recovery action',s.rescued,s.contacted],['Return confirmed',s.returned,s.contacted],
    ['Human takeover',s.taken,s.total]];
  const rates=assumptions(s);
  const lines=[['Messages',s.sent,rates.message],['Desk takeovers',s.taken,rates.desk],['Model requests',s.modelCalls,rates.model],['Voice attempts',s.voiceCalls,rates.voice]];
  const total=lines.reduce((sum,[,quantity,price])=>sum+(price||0)*quantity,rates.fixed);
  const value=s.rescued?total/s.rescued:null;
  const example=!!sessionStorage.costs||!Object.values(s.rates).some(v=>v>0);
  const handoffs=Object.entries(s.handoffs).sort((a,b)=>b[1]-a[1]);
  return `<div class="panels">
    <article><h2>Recovery funnel</h2><p>First contact uses eligible cases. Reply and recovery rates use contacted shipments.</p>
      ${counts.map(([k,a,b])=>`<div class="barrow"><div class="between"><span>${k}</span><b>${a} / ${b} · ${percent(a,b)}</b></div><progress max="${b||1}" value="${a}"></progress></div>`).join('')}
    </article>
    <article><div class="between"><h2>Cost per verified rescue</h2><button id="rates">Edit rates</button></div>
      <div class="costtotal"><strong>${value==null?'—':'₹'+value.toFixed(2)}</strong><span class="badge ${value!=null&&value<10?'resolved':'review'}">Target under ₹10</span></div>
      <p>${example?'Illustrative estimate':'Configured rates'} · ₹${total.toFixed(2)} total · ${s.rescued} rescues</p>
      <dl>${lines.map(([k,n,p])=>`<dt>${k}</dt><dd>${n} × ₹${p||0}</dd>`).join('')}<dt>Fixed costs</dt><dd>₹${rates.fixed}</dd></dl>
      <p class="note">Rescues count verified reattempts, address changes and prepaid requests. ${s.disputedRescues} of these actions have been disputed. Measure actual deliveries and avoided returns from courier scans.</p>
    </article>
    ${breakdown('By language',s.languages)}
    ${breakdown('By failure reason',s.reasons)}
    <article><h2>Why cases reached the desk</h2>${table(['Last reason','Cases'],handoffs.map(([k,v])=>[esc(k),v]),'No handoffs yet')}</article>
    <article><h2>Service levels</h2>${table(['Measure','Current','Goal'],[
      ['Median resolution',duration(s.median),'Under 2h'],['P90 resolution',duration(s.p90),'Monitor'],
      ['Open over 2 hours',s.overdue,'Review'],['Disputed actions',s.disputes,'Review all'],
      ['Reattempt delivered','Awaiting scans','Over 70%'],['Final RTO','Awaiting scans','Below 24%']
    ])}</article>
  </div>`;
}

function policyEditor(brand) {
  const {session,modal,api,esc,label,refresh,toast}=settings;
  const rule=session.brands[brand];
  const boxes=(name,values,title)=>`<fieldset><legend>${title}</legend>${values.map(k=>
    `<label class="tick"><input type="checkbox" name="${name}_${k}" ${rule[name].includes(k)?'checked':''}>${label[k]}</label>`).join('')}</fieldset>`;
  const all=['reattempt','address_update','prepaid','rto'],langs=['en','hi','hinglish','ta'];
  modal('Edit '+esc(brand),`<label>Tone<select name="tone">${['warm','concise'].map(t=>`<option ${rule.tone===t?'selected':''}>${t}</option>`).join('')}</select></label>
    ${boxes('languages',langs,'Languages')+boxes('actions',all,'Permitted actions')}
    <p>Keep at least one language and action. Removing approval for a pending change routes it to the desk. STOP always applies.</p>`,
    'Save policy',async d=>{
      const actions=all.filter(k=>d['actions_'+k]);
      const languages=langs.filter(k=>d['languages_'+k]);
      if (!languages.length||!actions.length) throw new Error('Select at least one action and language.');
      await api('policies',{brand,rule:{tone:d.tone,languages,actions,version:rule.version}});
      toast('Policy saved');await refresh();
    });
}
function policies() {
  const {session,esc,label}=settings;
  const rows=Object.entries(session.brands).map(([brand,v])=>[
    `<b>${esc(brand==='default'?'Default settings':brand)}</b>`,esc(v.tone),
    v.languages.map(l=>label[l]).join(', '), v.actions.map(l=>label[l]).join(' · '),
    brand!=='default'?`<button data-policy="${esc(brand)}">Edit</button>`:'Base rule']);
  return `<div class="panels"><article class="wide"><h2>Brand permissions</h2><p>Changes apply to this workspace. The agent checks permissions again before writing.</p>
    ${table(['Brand','Tone','Languages','Allowed actions','Settings'],rows)}</article>
    <article><h2>Delivery calendar</h2><p>Available dates in India</p><div class="datechips">${session.dates.map(d=>`<span>${d}</span>`).join('')}</div>
      <p>Morning, afternoon and evening. Sundays are excluded.</p></article>
    <article><h2>Contact policy</h2><p>One reminder, then desk review. A caller with recorded consent may receive the reminder by phone instead. STOP blocks outbound contact across shipments.</p></article></div>`;
}
function ledger() {
  const {session:{health:h,demo},esc,time,stamp,label}=settings;
  const m=h.transport;
  const pending=operations.filter(o=>o.phase!=='verified');
  const retries=operations.reduce((n,o)=>n+o.retries,0);
  const rows=operations.filter(o=>filter==='all'||(filter==='failed'?o.phase!=='verified':filter==='retried'?o.retries:o.phase==='verified'));
  const recent=operations.filter(o=>o.phase==='verified');
  return `<div class="panels">
    <article class="wide"><div class="between"><h2>Transport health</h2><span class="badge ${h.status==='Retrying'?'review':'resolved'}">${esc(h.status)}</span></div>
    ${tiles([['Request budget',m?m.used+' / '+m.capacity:'—',m?'Rolling minute':'Simulation'],['HTTP 429',m?.throttles??'—','Rate limits'],['Transport faults',m?.faults??'—','5xx or lost replies'],['Retries',m?.retries??retries,m?'Since process start':'Simulated writes']])}
    <p>${demo?'Local simulator':h.last?'Last page received '+stamp(h.last)+' at '+time(h.last):'Waiting for first page'} · ${esc(h.storage||'Local')} · ${esc(h.provider||'local')} intent engine · ${esc(h.voice||'Chat reminders')}${h.revision?' · Build '+esc(h.revision.slice(0,7)):''}</p></article>
    <article class="wide"><div class="between"><h2>Write history</h2><div class="seg">${[['all','All '+operations.length],['failed','Needs review '+pending.length],['retried','Retried'],['verified','Verified '+recent.length]].map(([value,title])=>
      `<button class="${filter===value?'chosen':''}" data-audit="${value}">${title}</button>`).join('')}</div></div>
      ${table(['Shipment','Action','Status','Receipt or slot','Retries','Key prefix','When · IST',''],rows.slice(0,shown).map(o=>[
        `<b>${esc(o.awb)}</b><br><small>${esc(o.brand)}</small>`,esc(label[o.action]),
        `<span class="badge ${o.phase==='verified'?'resolved':'review'}">${esc(o.phase)}</span>`,
        esc(o.date?o.date+' · '+o.slot:o.receipt||'Pending'),o.retries,`<code>${esc(o.key)}</code>`,
        stamp(o.created)+' · '+time(o.created),`<button data-open="${esc(o.id)}">Review</button>`
      ]),'No writes in this view')}
      ${rows.length>shown?'<button id="showmore">Load more</button>':''}
      <p>Each row represents a single confirmed action. Recheck an uncertain entry from the shipment view. The stored key is reused.</p>
    </article>
  </div>`;
}

function lab() {
  const {esc,label,time}=settings;
  const r=results[selected],errors=r?.results.filter(x=>x.checks.length)||[];
  const names={challenges:'Challenge cases',pilot:'Pilot pack v1.1'};
  const scores=obj=>table(['Group','Passed','Rate'],Object.entries(obj).map(([key,row])=>[
    esc(label[key]||key.replaceAll('_',' ')),row.passed+' / '+row.total,percent(row.passed,row.total)
  ]));
  return `<div class="panels">
    ${Object.entries(names).map(([k,title])=>`<article class="suite ${r&&selected===k?'picked':''}"><div class="between"><h2>${title}</h2>${results[k]?`<button class="textlink" data-result="${k}">View ${results[k].passed}/${results[k].total}</button>`:''}</div>
    <p>${k==='pilot'?'Run all 300 supplied conversations. Checks exact dates, time slots, address fields, writes, reminders and STOP.':'Run 50 custom scenarios including conflicting instructions, multilingual edits, lost responses and manual takeover.'}</p>
    <button class="primary" data-suite="${k}" ${running?'disabled':''}>${running===k?'Running…':k==='pilot'?'Run 300 conversations':'Run 50 checks'}</button></article>`).join('')}
    <p class="wide labnote">Isolated simulator · fixed IST clock · local agent · no external model calls or live shipment writes. Results measure regression coverage.</p>
    ${failure?`<p class="wide error" role="alert">${esc(failure)}</p>`:''}
    ${r?`<article class="wide"><div class="between"><h2>${names[selected]} · ${percent(r.passed,r.total)} passed</h2><button id="download">Export JSON</button></div>
    ${tiles([['Strict outcomes',r.passed+'/'+r.total,'Includes field checks'],['Labels',r.matched+'/'+r.total,'Outcome matches'],['PINs rejected',r.rejected+'/'+r.badPins,'Expected rejections'],['TMS events',r.writes,r.ms+' ms · '+time(r.at)]])}</article>
    <article><h2>Outcome accuracy</h2>${scores(r.byAction)}</article>
    <article><h2>Language accuracy</h2>${scores(r.byLanguage)}
    <p class="note">A wrong slot or landmark fails the strict check, even when the action label is correct.</p></article>
    <article class="wide"><div class="between"><h2>Case results</h2><button id="failures">${onlyFailures?'Show all':'Failures only · '+errors.length}</button></div>
    ${table(['Case','Scenario','Language','Expected','Observed','Events','Result'],(onlyFailures?errors:r.results).map(x=>[
      esc(x.id),esc(label[x.title]||x.title),esc(label[x.language]),esc(label[x.expected]||x.expected),esc(label[x.actual]||x.actual),x.writes,
      x.checks.length?esc(x.checks.join(' · ')):'<span class="badge resolved">Pass</span>'
    ]),'No failed cases')}</article>`:''}
  </div>`;
}
function paint() {
  const html=({insights,policies,ledger,lab})[showing]?.()||'';
  if (html===lastHtml) return;
  const scroll=[...extra.querySelectorAll('.scrolltable')].map(x=>[x.scrollLeft,x.scrollTop]);
  lastHtml=html;
  extra.innerHTML=html;
  extra.querySelectorAll('.scrolltable').forEach((el,i)=>{if(scroll[i]) [el.scrollLeft,el.scrollTop]=scroll[i];});
}
extra.addEventListener('click',async e=>{
  const b=e.target.closest('button');
  if (!b) return;
  const d=b.dataset;
  if (b.id==='rates') return editCosts(settings.session.stats);
  if (d.policy) return policyEditor(d.policy);
  if (d.open) return settings.open(d.open);
  if (d.audit) {filter=d.audit;shown=60;}
  if (b.id==='showmore') shown+=60;
  if (d.result) {selected=d.result;onlyFailures=false;failure='';}
  if (b.id==='failures') onlyFailures=!onlyFailures;
  if (d.suite && !running) {
    running=d.suite;failure='';onlyFailures=false;paint();
    try {results[d.suite]=await settings.api('lab/run',{suite:d.suite});selected=d.suite;}
    catch(err){failure=err.message;}
    finally {running='';}
  }
  if (b.id==='download') {
    const link=document.createElement('a');
    link.href=URL.createObjectURL(new Blob([JSON.stringify(results[selected],null,2)],{type:'application/json'}));
    link.download='relay-'+selected+'-results.json';link.click();setTimeout(()=>URL.revokeObjectURL(link.href),1000);
  }
  paint();
});
export function showPanel(view,context) {
  showing=view;settings=context;
  paint();
  if (view==='ledger') context.api('operations').then(d=>{
    operations=d.operations;
    if(showing==='ledger') paint();
  }).catch(err=>context.toast(err.message));
}
