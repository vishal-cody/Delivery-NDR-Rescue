// Runs in the dedicated speech worker. No private audio or transcript logging.
import loadVosk from './vosk.js';

const RATE=16000;
const join=(...words)=>words.filter(Boolean).join(' ').trim();

export async function openEnglish(response) {
  if (!response.ok||!response.body) throw new Error('English model unavailable');
  const lib=await loadVosk({print(){},printErr(){}});
  lib.SetLogLevel(-1);
  const stream=response.body.pipeThrough(new DecompressionStream('gzip'));
  const bytes=new Uint8Array(await new Response(stream).arrayBuffer());
  const end=bytes.subarray(0,4096).indexOf(10);
  if (end<0) throw new Error('Invalid model directory');
  const entries=JSON.parse(new TextDecoder().decode(bytes.subarray(0,end)));
  let offset=end+1;
  lib.FS.mkdir('/model');
  for (const [name,size] of entries) {
    if (!/^[\w][\w./-]*$/.test(name)||name.includes('..')||
        !Number.isSafeInteger(size)||size<0||offset+size>bytes.length) throw new Error('Invalid model entry');
    if (name.endsWith('/')) lib.FS.mkdir('/model/'+name.slice(0,-1));
    else lib.FS.writeFile('/model/'+name,bytes.subarray(offset,offset+size));
    offset+=size;
  }
  if (offset!==bytes.length) throw new Error('Incomplete model');
  const model=new lib.Model('/model');
  return {begin:hold=>new Turn(lib,model,hold),close:()=>model.delete()};
}

// Endpoint locally, including a short pause for "yes ... actually". Carry
// complete decoder segments across pauses. A lost continuation needs review.
class Turn {
  constructor(lib,model,hold) {
    this.lib=lib;this.hold=hold;
    this.decoder=new lib.Recognizer(model,RATE);
    this.decoder.SetWords(true);
    this.ptr=lib._malloc(2048*4);
    this.text=this.preview='';this.confidence=1;
    this.quiet=0;this.stable=0;this.floor=0.002;
  }
  collect(data) {
    if (!data.text) return;
    this.text=join(this.text,data.text);
    this.continuation=false;
    for (const word of data.result||[]) this.confidence=Math.min(this.confidence,word.conf);
  }
  feed(chunk) {
    if (!(chunk instanceof Float32Array)||!chunk.length||chunk.length>2048) throw new Error('Invalid sample block');
    let energy=0;
    const {lib,decoder,ptr}=this;
    for (let i=0;i<chunk.length;i++) {
      energy+=chunk[i]*chunk[i];
      lib.HEAPF32[ptr/4+i]=chunk[i]*32768;
    }
    const rms=Math.sqrt(energy/chunk.length);
    const loud=rms>Math.max(0.006,this.floor*3);
    // Track steady fan / room noise more slowly than a falling voice.
    this.floor+=Math.min(0.025,rms-this.floor)*(loud?0.025:0.06);
    if (loud&&this.text&&this.quiet>RATE*0.35) this.continuation=true;
    this.quiet=loud?0:this.quiet+chunk.length;
    const endpoint=decoder.AcceptWaveform(ptr,chunk.length);
    if (endpoint) this.collect(JSON.parse(decoder.Result()));
    const partial=endpoint?'':JSON.parse(decoder.PartialResult()).partial;
    const preview=join(this.text,partial);
    const changed=preview!==this.preview;
    this.preview=preview;
    this.stable=changed?0:this.stable+chunk.length;
    const decision=/^(?:yes|yeah|yep|okay|ok|no|confirm|correct|cancel)\b/i.test(preview);
    const wait=decision?1.75:1.15;
    if (!this.hold&&preview&&this.quiet>=RATE*wait) return this.finish();
    // With continuous background noise, rely on the decoder's own endpoint.
    // Never send a possible confirmation on that weaker signal alone.
    if (!this.hold&&this.text&&!partial&&this.stable>RATE*2.5) return {...this.finish(),review:true};
    if (changed) return {type:'partial',text:preview};
  }
  finish() {
    this.collect(JSON.parse(this.decoder.FinalResult()));
    return {type:'final',text:this.text||this.preview,confidence:this.confidence,
      review:!!this.continuation||!this.text||!Number.isFinite(this.confidence)||this.confidence<0.55};
  }
  close() {
    this.decoder.delete();this.lib._free(this.ptr);
  }
}
