import {test} from 'node:test';
import assert from 'node:assert/strict';
import {runSuite,unpack} from '../src/lab/index.js';
import {replay} from '../src/lab/replay.js';
import {challenges} from '../src/lab/cases.js';

test('isolated adversarial worker checks exact outcomes without returning chat text',async()=>{
  const r=await runSuite('challenges');
  assert.equal(r.total,challenges.length);
  assert.deepEqual(r.results.filter(x=>x.checks.length),[]);
  assert.equal(r.passed,r.total);
  assert.ok(!JSON.stringify(r).includes('Flat 15'));
  assert.equal(r.byLanguage.ta.passed,r.byLanguage.ta.total);
  assert.equal(r.rejected,2);
});
test('a correct label with a wrong structured field fails the grade',async()=>{
  const copy=structuredClone(challenges[0]);
  copy.gold.slot='morning';
  const r=await replay([copy]);
  assert.equal(r.matched,1);
  assert.equal(r.passed,0);
  assert.deepEqual(r.results[0].checks,['Incorrect slot']);
});
test('lab accepts only curated suites and a verified pilot archive',async()=>{
  await assert.rejects(()=>runSuite('file:///untrusted'),err=>err.status===400);
  await assert.rejects(()=>unpack(Buffer.from('wrong data')),err=>err.status===502);
});
