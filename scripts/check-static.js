// Run on Vercel with no installed packages or credentials. Only public/ is published.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFileSync,readdirSync} from 'node:fs';
import {resolve,posix} from 'node:path';
import {createHash} from 'node:crypto';

const config=JSON.parse(readFileSync('vercel.json','utf8'));
assert.equal(config.outputDirectory,'public');
const assets=['app.js','call-privacy.js','call-session.js','call.css','call.js','chat.html','chat.js','checkout.js','index.html',
  'listening.js','mark.svg','mira.svg','offline-speech.js','output.js','panels.js','playback.js','studio.css','studio.js','style.css',
  'speech/worker.js','speech/pcm.js','speech/engine.js','speech/vosk.js','speech/LICENSE.txt','speech/en-0.15.bin'];
const vendor=new Map([
  ['speech/en-0.15.bin','51fff8683c55a3169e9baf5d2fb1fabbb65ccadb97b176e4febc3163e5d871c8'],
  ['speech/vosk.js','a9f0aaa179992d9e4e1c030ccdb73565b9b3a68e8b955b0f08b9002e2c8f0791'],
  ['speech/LICENSE.txt','4226343c558df66448f3998ecd121beef5d878b1b5170fec061e446bb8d0cd46']
]);
const files=readdirSync('public',{withFileTypes:true}).flatMap(f=>{
  if (f.name!=='speech') return [f];
  assert.ok(f.isDirectory());
  return readdirSync('public/speech',{withFileTypes:true}).map(x=>({name:'speech/'+x.name,isFile:()=>x.isFile()}));
});
assert.deepEqual(files.map(f=>f.name).sort(),assets.sort(),'Unexpected or missing public files');
for (const f of files) {
  assert.ok(f.isFile(),'Only regular static files may be published');
  const path=resolve('public',f.name);
  if (vendor.has(f.name)) {
    assert.equal(createHash('sha256').update(readFileSync(path)).digest('hex'),vendor.get(f.name),'Unexpected speech asset '+f.name);
    continue;
  }
  const body=readFileSync(path,'utf8');
  assert.ok(body.trim(),f.name+' is empty');
  assert.doesNotMatch(body,/\b(?:TMS_API_KEY|STORAGE_SECRET|DATABASE_URL|OPS_TOKEN|TWILIO_AUTH_TOKEN|GEMINI_API_KEY|ELEVENLABS_API_KEY|ELEVENLABS_VOICE_ID)\b/);
  if (f.name.endsWith('.js')) {
    execFileSync(process.execPath,['--check',path],{stdio:'inherit'});
    for (const match of body.matchAll(/(?:from |new URL\()['"]\.\/([^'"]+)['"]/g))
      assert.ok(assets.includes(posix.join(posix.dirname(f.name),match[1])),'Missing browser module '+match[1]);
  }
  if (f.name.endsWith('.html')) {
    for (const match of body.matchAll(/(?:src|href)="([^"#?]+)(?:[?#][^"]*)?"/g))
      assert.ok(assets.includes(match[1].replace(/^\//,'')) ||
        config.rewrites.some(rule=>rule.source===match[1]),'Unresolved asset '+match[1]);
  }
}
console.log('Static desk and chat ready.',assets.length,'public files. API requests go to Render.');
