import {readFileSync} from 'node:fs';
import {parsePack,replay} from '../src/lab/replay.js';
import {challenges} from '../src/lab/cases.js';

const file=process.argv[2]||'../sample_conversations.jsonl';
const rows=file==='--challenges'?challenges:parsePack(readFileSync(file,'utf8'));
const r=await replay(rows);
console.table(r.byAction);
console.table(r.byLanguage);
for (const row of r.results.filter(x=>x.checks.length)) {
  console.error(row.id,row.expected,row.actual,row.checks.join(', '));
}
console.log('Labels',r.matched+'/'+r.total,'| Strict',r.passed+'/'+r.total,
  '| Bad PINs rejected',r.rejected+'/'+r.badPins,'| Simulated writes',r.writes,'| ms',r.ms);
if (r.passed!==r.total) process.exitCode=1;
