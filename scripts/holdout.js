// Synthetic, post-implementation probe. Targets are withheld from the provider.
// Keep this benchmark local even if a previous command is copied verbatim.
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {Desk} from '../src/agent.js';
import {Store} from '../src/store.js';
import {sample} from '../src/demo.js';
import {safeWords,configuredInterpreter} from '../src/interpret.js';
if (process.argv.includes('--live')) {
  console.error('Live provider requests are disabled in the ₹0 build. Run npm run holdout instead.');
  process.exit(1);
}
const files=['agent','interpret','understand','assist','copilot'];
const revision=createHash('sha256');
for(const f of files) revision.update(readFileSync(new URL('../src/'+f+'.js',import.meta.url),'utf8').replace(/^\uFEFF/,'').replaceAll('\r\n','\n'));
const rows=JSON.parse(readFileSync(new URL('./holdout.json',import.meta.url),'utf8').replace(/^\uFEFF/,''));
const now=Date.parse('2026-12-22T10:30:00+05:30');
async function run(predictions) {
  const asked=[],labels=[],store=new Store();
  let current=-1;
  const ai={provider:'gemini',async classify(text,lang,context) {
    if (!safeWords(text)) return {state:'skipped'};
    asked.push({case:current,lang,context,text});
    const guess=predictions?.get(current);
    return guess?{...guess,state:'suggested',provider:'gemini'}:{state:'skipped'};
  }};
  const desk=new Desk(store,{now:()=>now,ai});
  try {
    for (const [i,[lang,utterance]] of rows.entries()) {
      current=i;
      const c=desk.ingest(sample(200+i,'CUSTOMER_NOT_REACHABLE',lang,now));
      // First turn supplies an eligible day, second turn tests context and meaning.
      await desk.receive(c.id,'2026-12-23');
      await desk.receive(c.id,utterance);
      if (c.operations.length) throw new Error('Unconfirmed write detected');
      const action=c.proposal?.action;
      const prediction=action==='reattempt'?c.proposal.payload.slot:action||
        (c.state==='review'?'handoff':c.asking?'address':c.outcome==='no_promise'?'policy':'clarify');
      labels.push(prediction);
    }
    return {asked,labels};
  } finally {store.db.close();}
}
const baseline=await run();
const live=process.argv.includes('--live');
const stats={revision:revision.digest('hex').slice(0,12),conversations:rows.length,routed:baseline.asked.length,
  mode:live?'single Gemini batch':'offline'};
let augmented;
if (live) {
  const provider=configuredInterpreter();provider.timeout=30000;
  const ids=baseline.asked.map(q=>q.case);
  if (new Set(ids).size!==ids.length) throw new Error('Unexpected repeated turn');
  const result=await provider.batch(baseline.asked);
  if (result.state!=='suggested') throw new Error('Batch '+result.state);
  stats.model=provider.model;stats.reportedTokens=result.tokens;
  augmented=await run(new Map(ids.map((id,i)=>[id,result.suggestions[i]])));
}
const score=(set,group)=>group.filter(i=>rows[i][2]===set.labels[i]).length;
const indices=rows.map((_,i)=>i);
const group=items=>({n:items.length,local:score(baseline,items),assisted:augmented?score(augmented,items):undefined});
stats.overall=group(indices);stats.modelEligible=group(baseline.asked.map(q=>q.case));
stats.byLanguage=Object.fromEntries(['en','hinglish','hi','ta'].map(k=>[k,group(indices.filter(i=>rows[i][0]===k))]));
stats.unconfirmedWrites=0;
stats.misses=indices.filter(i=>rows[i][2]!== (augmented||baseline).labels[i]).map(i=>({row:i+1,expected:rows[i][2],observed:(augmented||baseline).labels[i]}));
console.log(JSON.stringify(stats,null,2));
