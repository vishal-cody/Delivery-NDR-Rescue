import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {Worker} from 'node:worker_threads';
import {Failure} from '../tms.js';

const source='https://d2ufls9ug2ki79.cloudfront.net/uploaded/1797841775583-dellivery_pack_v1.1.zip';
const digest='29a1c5287bb14d4022de9d16c6a749442c14733f60bb28daef99e2c5bc58c1fb';
let running=false;

export async function unpack(bytes) {
  if (createHash('sha256').update(bytes).digest('hex')!==digest)
    throw new Failure(502,'Unexpected pilot archive');
  const {unzipSync,strFromU8}=await import('fflate');
  const name='sample_conversations.jsonl';
  const files=unzipSync(bytes,{filter:f=>f.name===name});
  return strFromU8(files[name]);
}

async function pilot() {
  if (process.env.PILOT_ZIP) return unpack(await readFile(process.env.PILOT_ZIP));
  const res=await fetch(source,{redirect:'error',signal:AbortSignal.timeout(15000)});
  if (!res.ok || Number(res.headers.get('content-length'))>256000) throw new Failure(502);
  const parts=[];
  let size=0;
  for await (const chunk of res.body) {
    size+=chunk.length;
    if (size>256000) throw new Failure(502);
    parts.push(chunk);
  }
  return unpack(Buffer.concat(parts));
}

export async function runSuite(suite) {
  if (!['challenges','pilot'].includes(suite)) throw new Failure(400);
  if (running) throw new Failure(429);
  running=true;
  try {
    const workerData=suite==='pilot'?await pilot():null;
    const result=await new Promise((resolve,reject)=>{
      const worker=new Worker(new URL('./worker.js',import.meta.url),{
        workerData,env:{},resourceLimits:{maxOldGenerationSizeMb:96}
      });
      const timer=setTimeout(()=>{worker.terminate();reject(new Failure(503));},60000);
      worker.once('message',resolve);
      worker.once('error',()=>reject(new Failure(500)));
      worker.once('exit',code=>{clearTimeout(timer);if(code) reject(new Failure(503));});
    });
    return {...result,suite};
  } catch (e) {throw e instanceof Failure?e:new Failure(502);}
  finally {running=false;}
}
