import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {Store} from '../src/store.js';
import {Desk} from '../src/agent.js';

const events=readFileSync(process.argv[2]||'../ndr_events.jsonl','utf8').trim().split(/\r?\n/).map(JSON.parse);
const store=new Store();
const desk=new Desk(store);
const counts={reason:{},attempt:{},language:{}};
const inc=(table,key)=>{table[key]=(table[key]||0)+1;};
try {
  for (const e of events) {
    inc(counts.reason,e.reason_code);inc(counts.attempt,e.attempt_no);
    inc(counts.language,e.customer?.preferred_language||'unknown');
    desk.ingest(e);
  }
  const firstCount=desk.cases.size;
  for (const e of events) desk.ingest(e);
  const cases=[...desk.cases.values()];
  const outbound=cases.reduce((n,c)=>n+c.messages.length,0);
  const distinctAwbs=new Set(cases.map(c=>c.awb)).size;
  const expected=events.filter(e=>!e.opted_out).length;
  assert.equal(cases.length,firstCount);
  assert.equal(cases.length,new Set(events.map(e=>e.ndr_id)).size);
  assert.equal(outbound,expected);
  assert.ok(!cases.some(c=>c.operations.length));
  console.log(JSON.stringify({events:events.length,distinctAwbs,threadsAfterTwoPasses:cases.length,
    firstMessages:outbound,brands:new Set(events.map(e=>e.brand)).size,...counts},null,2));
} finally {store.db.close();}
