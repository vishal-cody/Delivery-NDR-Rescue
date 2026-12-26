// Run on Vercel with no installed packages or credentials. Only public/ is published.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFileSync,readdirSync} from 'node:fs';
import {resolve} from 'node:path';

const config=JSON.parse(readFileSync('vercel.json','utf8'));
assert.equal(config.outputDirectory,'public');
const assets=['app.js','chat.html','chat.js','index.html','mark.svg','panels.js','style.css'];
const files=readdirSync('public',{withFileTypes:true});
assert.deepEqual(files.map(f=>f.name).sort(),assets,'Unexpected or missing public files');
for (const f of files) {
  assert.ok(f.isFile(),'Only regular static files may be published');
  const path=resolve('public',f.name);
  const body=readFileSync(path,'utf8');
  assert.ok(body.trim(),f.name+' is empty');
  assert.doesNotMatch(body,/\b(?:TMS_API_KEY|STORAGE_SECRET|DATABASE_URL|OPS_TOKEN|TWILIO_AUTH_TOKEN|GEMINI_API_KEY)\b/);
  if (f.name.endsWith('.js')) execFileSync(process.execPath,['--check',path],{stdio:'inherit'});
  if (f.name.endsWith('.html')) {
    for (const match of body.matchAll(/(?:src|href)="([^"#?]+)(?:[?#][^"]*)?"/g))
      assert.ok(assets.includes(match[1].replace(/^\//,'')) ||
        config.rewrites.some(rule=>rule.source===match[1]),'Unresolved asset '+match[1]);
  }
}
console.log('Static desk and chat ready. Seven public files. API requests go to Render.');
