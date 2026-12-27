// Optional offline rebuild. The three upstream downloads and their names
// are documented in docs/voice.md. No network requests or secrets here.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync,mkdirSync,writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {gunzipSync,gzipSync} from 'node:zlib';
import {unzipSync} from 'fflate';

const dir=process.argv[2];
assert.ok(dir,'Usage: node scripts/prepare-speech.js <directory with client.tgz, us.zip and apache2.txt>');
function verified(name,hash) {
  const data=readFileSync(resolve(dir,name));
  assert.equal(createHash('sha256').update(data).digest('hex'),hash,'Unexpected download for '+name);
  return data;
}
const tar=gunzipSync(verified('client.tgz','fd16fc7e64c935d7a79cf07c8f67d84232b6485376a59144af8a234979a9a4b4'));
const files=unzipSync(verified('us.zip','30f26242c4eb449f948e42cb302dd7a686cb29a3423a8367f99ff41780942498'));
const license=verified('apache2.txt','cfc7749b96f63bd31c3c42b5c471bf756814053e847c10f3eb003417bc523d30');
assert.equal(tar.toString('utf8',0,20),'package/dist/vosk.js');
const length=Number.parseInt(tar.toString('ascii',124,136),8);
const bundle=tar.toString('utf8',512,512+length);
const worker=Buffer.from(bundle.split('\n').find(l=>l.includes('var WorkerFactory = createBase64WorkerFactory(')).split("'")[1],'base64').toString();
const core=worker.slice(worker.indexOf('var LoadVosk = (function()'),worker.indexOf('module.exports = LoadVosk;')).trim();

// Replace Emscripten's string-generated JavaScript wrappers with ordinary
// closures. Keep the desk's script policy free of unsafe-eval.
function createNamedFunction(name,body) {
  return function(...args) {return body.apply(this,args);};
}
function craftInvokerFunction(name,types,owner,invoke,target) {
  const method=types[1]!==null&&owner!==null;
  const parameters=types.slice(method?1:2);
  const stack=parameters.some(t=>t.destructorFunction===undefined);
  return function(...args) {
    if (args.length!==types.length-2) throwBindingError('Invalid argument count');
    const destructors=stack?[]:null;
    const input=method?[this,...args]:args;
    const values=[];
    let result;
    try {
      for (const [i,type] of parameters.entries()) values.push(type.toWireType(destructors,input[i]));
      result=invoke(target,...values);
    } finally {
      if (stack) runDestructors(destructors);
      else values.forEach((v,i)=>parameters[i].destructorFunction?.(v));
    }
    if (types[0].name!=='void') return types[0].fromWireType(result);
  };
}
function __emval_get_method_caller(count,ptr) {
  const [result,...types]=__emval_lookupTypes(count,ptr);
  return __emval_addMethodCaller((receiver,key,destructors,offset)=>{
    const args=types.map(type=>{
      const value=type.readValueFromPointer(offset);
      offset+=type.argPackAdvance;
      return value;
    });
    let out;
    try {out=receiver[key](...args);}
    finally {args.forEach((v,i)=>types[i].deleteObject?.(v));}
    if (!result.isVoid) return result.toWireType(destructors,out);
  });
}
function replaceWrappers(core) {
  for (const [fn,after] of [[createNamedFunction,'var emval_free_list='],[craftInvokerFunction,'function heap32VectorToArray('],
    [__emval_get_method_caller,'function __emval_incref(']]) {
    const start=core.indexOf('function '+fn.name+'('),end=core.indexOf(after,start);
    assert.ok(start>0&&end>start&&end-start<4000);
    core=core.slice(0,start)+'\n'+fn.toString().replaceAll('\r\n','\n')+'\n'+core.slice(end);
  }
  assert.ok(!core.includes('new Function')&&!core.includes('new_(Function')&&core.endsWith('})();'));
  // Decode the embedded WASM bytes in memory. Fetching a data URL here
  // would first trip the worker's same-origin connection policy.
  const needle='if(!wasmBinary&&(ENVIRONMENT_IS_WORKER))';
  assert.ok(core.includes(needle));
  return core.replace(needle,'if(!wasmBinary&&!isDataURI(wasmBinaryFile)&&ENVIRONMENT_IS_WORKER)');
}

// A single compressed stream, with a short directory and no ZIP dependency
// in the browser. Model file bytes, names and upstream README are intact.
const prefix='vosk-model-small-en-us-0.15/';
const entries=[],data=[];
for (const [key,bytes] of Object.entries(files)) {
  assert.ok(key.startsWith(prefix));
  if (key===prefix) continue;
  const name=key.slice(prefix.length);
  assert.match(name,/^[\w][\w./-]*$/);
  assert.ok(!name.includes('..'));
  entries.push([name,bytes.length]);
  data.push(bytes);
}
const model=gzipSync(Buffer.concat([Buffer.from(JSON.stringify(entries)+'\n'),...data]));
const header='// Vosk-browser 0.0.8, Apache-2.0. Relay extracted the WASM loader,\n'+
  '// replaced dynamic wrappers, skipped data URL fetches and added an ES module export. See LICENSE.txt.\n';
const decoder=header+replaceWrappers(core)+'\nexport default LoadVosk;\n';
const notices=`Relay on-device English speech recognition

vosk-model-small-en-us-0.15, Copyright 2020 Alpha Cephei Inc
https://alphacephei.com/vosk/models/vosk-model-small-en-us-0.15.zip
Relay repacked the original model and README into en-0.15.bin.

Vosk API and vosk-browser 0.0.8, Apache License 2.0
https://github.com/alphacep/vosk-api
https://github.com/ccoreilly/vosk-browser
https://registry.npmjs.org/vosk-browser/-/vosk-browser-0.0.8.tgz
Relay extracted the WebAssembly loader, replaced dynamically generated
JavaScript functions with closures, skipped fetching inline WASM bytes
and exported it as an ES module.
See scripts/prepare-speech.js for the modifications.

`;
mkdirSync('public/speech',{recursive:true});
for (const [name,body] of [['en-0.15.bin',model],['vosk.js',decoder],['LICENSE.txt',notices+license.toString()]]) {
  writeFileSync('public/speech/'+name,body);
  console.log(name,Buffer.byteLength(body),createHash('sha256').update(body).digest('hex'));
}
