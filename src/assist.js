import {scenario,exampleTurn} from './scenarios.js';
import {noteSuggestion} from './copilot.js';
import {safeWords} from './interpret.js';

// These capabilities only exist in process. A client cannot opt arbitrary
// chat messages into the metered voice interpreter.
export const spokenTurn=Symbol('spoken delivery turn'),localTurn=Symbol('local delivery turn');
const timing=/\b(?:work|shift|office|breakfast|lunch|lunchtime|dinner|early|late|kaam|break)\b|काम|ऑफिस|कार्यालय|खाना|खाने|छुट्टी|வேலை|அலுவலகம்|சாப்பிட்ட|உணவு/iu;

// The evaluator always follows local rules. Public chat keeps its original
// fixed example. Calls are restricted to indirect scheduling suggestions.
export function canDemonstrate(desk,c) {
  return !!(desk.providers?.preview&&desk.ai.provider==='gemini'&&c.tenant==='demo'&&
    !c.evalOpened&&scenario(c.scenario)?.model);
}
export async function suggest(desk,c,text,pending,requested) {
  if (c.evalOpened||desk.ai.provider==='local'||requested===localTurn) return;
  const voice=requested===spokenTurn;
  if (voice) {
    if (c.tenant!=='demo'||!c.synthetic||!desk.providers||desk.ai.provider!=='gemini'||
        (desk.preview&&!desk.providers.preview)||!desk.voice.calls.active(c)||c.asking||pending?.action==='address_update') return;
    // Do not even give the provider adapter a raw transcript. Require a
    // delivery time cue and keep only non-identifying delivery vocabulary.
    text=safeWords(text);
    if (!text||!timing.test(text)||text.split(' ').length>30) return;
  } else if (desk.preview && (!requested||!canDemonstrate(desk,c)||text!==exampleTurn(c))) return;
  const g=await desk.ai.classify(text,c.lang,{
    reported:c.reason,pending:pending?.action,priorSlot:c.draft.slot,hasDay:!!c.draft.date
  },{allowance:desk.providers?.allowance,cache:desk.providers?.cache,room:desk.preview?desk:undefined});
  if (g.state==='skipped') return;
  c.modelStatus={state:g.state,provider:desk.ai.provider,cached:!!g.cached};
  desk.log(c,'Intent model · '+(g.cached?'cached suggestion':g.state));
  if (g.cached) c.modelHits=(c.modelHits||0)+1;
  else if (g.state!=='limited') {
    c.modelCalls=(c.modelCalls||0)+1;
    c.modelTokens=(c.modelTokens||0)+(g.tokens||0);
    c.inputTokens=(c.inputTokens||0)+(g.inputTokens||0);
  }
  if (g.state!=='suggested') return;
  if (voice && (g.topic!=='reattempt'||!g.slot||g.uncertain||g.secondary==='rto')) return;
  if (g.cause&&g.cause!=='unknown'&&g.cause!==c.analysis?.cause) {
    c.modelStatus.filtered=true;
    desk.log(c,'Unsupported model explanation excluded');
  }
  if (g.secondary==='prepaid'&&c.analysis?.payment!=='online') g.secondary='none';
  noteSuggestion(c,g);
  if (g.uncertain || g.topic==='redirect'||g.topic==='rto'||g.secondary==='rto') return;
  return g;
}
