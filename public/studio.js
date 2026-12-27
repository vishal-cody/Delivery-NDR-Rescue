export const policyNames={allow:'COD allowed',recommend:'Advance recommended',mandatory:'Advance required'};
const decisions={override:'Allow COD for this case',courier:'Verify courier-side issue',cleared:'Clear discrepancy'};
export function gallery({session,esc,label,icon},filter='All') {
  if (!session.demo) return '<div class="empty">Scenarios are available in the synthetic workspace only.</div>';
  const rows=session.scenarios||[],available=session.capabilities||{};
  const sections=['All',...new Set(rows.map(s=>s.group))];
  const facts={Intelligence:'spark',Voice:'phone',Payment:'wallet',Controls:'shield'};
  return `<div class="studio">
    <div class="between studio-filter"><div class="seg">${sections.map(s=>`<button data-group="${s}" class="${filter===s?'on':''}" aria-pressed="${filter===s}">${s}</button>`).join('')}</div>
    <small>${available.cacheOnly?'₹0 demo · No dialing or new Gemini or ElevenLabs requests':(available.gemini?'Gemini example enabled':'Local interpretation')+' · '+(available.speech?'ElevenLabs enabled':'Browser voice')}</small></div>
    <div class="scenario-grid">${rows.filter(s=>filter==='All'||s.group===filter).map(s=>{
      const {title,id,note,brand,group,lang,attempt}=s;
      const policy=session.brands[brand]?.advance;
      const body=id==='gemini'&&available.cacheOnly?'Try an indirect request. Review a cached suggestion if available, or choose a window after local clarification.':
        id==='gemini'&&!available.gemini?'Gemini is disabled. Try the same request and see the local clarification before picking a window.':note;
      return `<article class="scenario ${group.toLowerCase()}">
        <div class="between"><span class="scenario-tag">${icon(facts[group])}${group}</span><small>Attempt ${attempt}</small></div>
        <h2>${esc(title)}</h2><p>${esc(body)}</p>
        <div class="recipe">${esc(brand)} · ${group==='Payment'&&policy?policyNames[policy.mode]:esc(label[s.reason])}</div>
        <div class="between launch">${['voice','gemini'].includes(id)?`<select id="${id}-lang" aria-label="${id==='voice'?'Voice':'Gemini'} language">${['hi','hinglish','en','ta'].map(k=>`<option value="${k}" ${lang===k?'selected':''}>${label[k]}</option>`).join('')}</select>`:`<small>${label[lang]}</small>`}
        <button data-launch="${id}">Start scenario ${icon('forward')}</button></div></article>`;
    }).join('')}</div>
    <p class="studio-info">Each scenario creates a test shipment. Current brand settings apply. Try the multilingual reminder for an unanswered chat, or use Talk to AI Agent for a new conversation. No real phone call, payment or dispatch takes place.</p>
  </div>`;
}

export function steps(c,session,esc,icon) {
  const s=session.scenarios?.find(s=>s.id===c.scenario);
  if (!s||c.state==='stopped'||s.id==='voice'&&!c.mayCall&&c.voice?.stage!=='offered') return '';
  const intro=s.model&&session.capabilities?.cacheOnly?'Review the suggested window or choose one, then confirm. Cached suggestions are optional.':
    s.model&&!c.canSuggest?'Use local clarification, then confirm a slot.':s.note;
  const example=s.turn&&(!c.messages.some(m=>m.sender==='customer')||s.id==='takeover');
  const label=s.id==='takeover'?'Send STOP':s.model&&c.canSuggest&&!session.capabilities?.cacheOnly?'Try Gemini':'Send example';
  const finished=c.operations.some(o=>o.phase==='verified');
  if (finished||c.voice?.active||(s.id!=='takeover'&&(c.messages.some(m=>m.sender==='customer')||c.payment?.history?.length))) return '';
  return `<div class="guide"><div class="between"><b>${icon('play')}${esc(s.title)}</b><a href="#scenarios">Scenarios</a></div>
    <p>${esc(intro)}</p>
    ${example?`<div class="example"><q>${esc(s.translations?.[c.lang]||s.turn)}</q><button data-action="example">${label} ${icon('send')}</button></div>`:''}
    ${s.id==='voice'&&c.mayCall?`${session.capabilities?.cacheOnly?`<button data-action="voice-invite">${icon('phone')} Simulate no reply</button> `:''}<button data-action="voice-demo">Try keypad</button>`:''}
    ${s.id==='voice'&&c.voice?.stage==='offered'?`<button data-action="call">${icon('phone')} Answer in browser</button> <button data-action="voice-miss">No answer · Send to desk</button>`:''}
  </div>`;
}
export function quickChoices(c,esc) {
  if (!c.choices?.length||c.voice?.active) return '';
  return `<div class="simquick" aria-label="Suggested customer responses">${c.choices.map((opt,i)=>
    `<button data-choice="${i}">${esc(opt.label||opt.text)}</button>`).join('')}</div>`;
}
export function policyFields(p={}) {
  const control=(key,values)=>`<select name="${key}">${values.map(([id,label])=>
    `<option value="${id}" ${id===p[key]?'selected':''}>${label}</option>`).join('')}</select>`;
  return `<fieldset class="advance"><legend>Advance payment</legend>
    <label>Policy${control('mode',Object.entries(policyNames))}</label>
    <label>Applies after${control('threshold',[1,2,3].map(n=>[n,n+' failed attempt'+(n===1?'':'s')]))}</label>
    ${[['addressExempt','Exempt address issues'],['courierExempt','Exempt verified courier-side issues'],['allowOverride','Allow justified desk overrides']].map(([k,v])=>
      `<label class="tick"><input type="checkbox" name="${k}" ${p[k]?'checked':''}>${v}</label>`).join('')}</fieldset>`;
}
export function policyValue(d) {
  return {mode:d.mode,threshold:Number(d.threshold),addressExempt:!!d.addressExempt,
    courierExempt:!!d.courierExempt,allowOverride:!!d.allowOverride};
}

export function inspectorTabs(tab,c) {
  return `<div class="inspector">${['Shipment','Copilot','Timeline'].map(s=>
    `<button data-inspector="${s}" aria-pressed="${s===tab}" class="${s===tab?'on':''}">${s}${s==='Copilot'&&c.suspect?'<i aria-label="Review needed"></i>':''}</button>`).join('')}</div>`;
}
export function copilotPanel(c,mine,{time,esc,icon}) {
  const a=c.copilot,p=c.payment,model=c.modelStatus;
  if (!a||!p) return '';
  const provider=model?.provider==='gemini'?'Gemini':'Local model';
  const label=model?provider+' · '+(model.cached?'cached':({suggested:'suggestion',invalid:'invalid output',unavailable:'unavailable',limited:'limit reached'})[model.state]||'local fallback'):'Local analysis';
  const signal=a.suggestion;
  const details=signal?[signal.topic,signal.secondary!=='none'&&signal.secondary,signal.slot,signal.uncertain?'uncertain':''].filter(Boolean).map(x=>esc(x.replaceAll('_',' '))).join(' · '):'';
  const canReview=c.state!=='stopped'&&(a.suspect||p.canVerify||p.canOverride);
  const canDecide=mine&&canReview;
  const action=k=>`<button data-decision="${k}">${decisions[k]}</button>`;
  return `<section class="copilot">
    <div class="between"><h2>${icon('spark')} Ops copilot</h2><span class="risk ${a.risk}">${a.risk}</span></div>
    <div class="signal-summary"><small>${label}</small>${details?`<b>${details}</b>`:''}<p>${esc(a.summary)}</p>
      ${model?.filtered?'<small>Unconfirmed model details excluded</small>':''}</div>
    <div class="comparison ${a.suspect?'suspect':''}">
      <small>Courier report</small><b>${esc(a.reported)}</b>
      <small>Possible explanation</small><b>${esc(a.possible)}</b>
      ${a.suspect?'<span>Unverified discrepancy</span>':a.mismatch?'<span>Reviewed by desk</span>':''}
    </div>
    <h3>Recommended action</h3><p>${esc(a.next)}</p>
    ${a.explanation.length?`<h3>Why it matters</h3>${a.explanation.map(e=>`<p class="reason-line">${esc(e)}</p>`).join('')}`:''}
    ${a.missing.length?`<h3>Still needed</h3><p>${a.missing.map(esc).join(' · ')}</p>`:''}
    <div class="policy-result"><h3>${icon('wallet')} ${policyNames[p.mode]}</h3>
    <p>Attempt ${c.attempt}${p.mode!=='allow'?' · Applies from '+p.threshold:''}${p.exception?' · '+esc(p.exception)+' exemption':''}</p>
    <b>${p.paid?(p.demo?'Demo payment complete':'Prepaid'):p.locked?'Booking locked':p.recommended?'Cash still available':'No payment lock'}</b></div>
    ${canDecide?`<div class="decisions"><small>Use independently checked evidence.</small>
      ${p.canOverride?action('override'):''}${a.suspect||p.canVerify?action('courier')+action('cleared'):''}</div>`:
      canReview&&c.state!=='human'?'<button class="review-take" data-action="take">Take over for review</button>':''}
    ${c.decisions.map(d=>`<div class="decision"><b>${decisions[d.decision]}</b><p>${esc(d.reason)}</p><small>${esc(d.owner)} · ${time(d.at)} · Policy v${d.policy}</small></div>`).join('')}
    <p class="caution">Advisory only. The courier report stays unchanged.</p>
  </section>`;
}
export function decisionDialog(decision,c,modal,submit) {
  if (!Object.hasOwn(decisions,decision)) return;
  const isDemo=c.payment.demo;
  const text=decision==='override'?'This exception permits COD for this shipment under the current policy. It still needs a customer-confirmed booking.':
    'Use independent dispatch evidence. Customer statements alone cannot verify who caused a failure.';
  modal(decisions[decision],`<p>${text}</p>${isDemo?'<p>Simulation only. Describe a hypothetical check without including personal details.</p>':''}
    <label>Reason for decision<input name="reason" required minlength="12" maxlength="220" autocomplete="off" placeholder="Record the evidence checked"></label>
    <label class="tick"><input type="checkbox" name="verified" required>I reviewed the supporting evidence</label>`,
    'Record decision',d=>submit({decision,justification:d.reason}));
}
export function stateLabel(c) {
  if (!c.payment) return '';
  const p=c.payment;
  if (p.paid&&p.demo) return 'Demo payment complete';
  if (p.locked) return p.pending?'Payment pending':'Advance required';
  if (p.exception) return 'COD exception · '+p.exception;
  if (p.recommended) return 'Advance recommended';
  if (p.mode==='mandatory') return 'Mandatory from attempt '+p.threshold;
  return p.demo?'COD allowed':'No advance required';
}
