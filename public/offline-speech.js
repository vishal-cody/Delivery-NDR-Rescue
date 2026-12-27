// The worker owns one local model per active microphone. Each listening
// interval gets a fresh decoder and worklet. A late result cannot cross turns.
export function supportsEnglish(env,locale) {
  return /^en(?:-|$)/i.test(locale)&&!!(env.isSecureContext&&env.Worker&&env.WebAssembly&&
    env.DecompressionStream&&env.AudioWorkletNode&&(env.AudioContext||env.webkitAudioContext));
}

const modules=new WeakMap();
function worklet(context) {
  if (!modules.has(context)) {
    const task=context.audioWorklet.addModule(new URL('./speech/pcm.js',import.meta.url))
      .catch(error=>{modules.delete(context);throw error;});
    modules.set(context,task);
  }
  return modules.get(context);
}

export class EnglishInput {
  constructor(env,clock) {
    this.env=env;this.clock=clock;this.turn=0;
  }
  prepare(context) {
    if (this.pending) return this.pending;
    if (!context?.audioWorklet||context.sampleRate<16000) return Promise.resolve(false);
    const task=this.pending=new Promise(resolve=>{this.resolve=resolve;});
    try {
      const worker=this.worker=new this.env.Worker(new URL('./speech/worker.js',import.meta.url),{type:'module'});
      const ready=new Promise(resolve=>{this.modelReady=resolve;});
      Promise.all([ready,worklet(context)]).then(()=>{
        if (this.worker!==worker) return;
        this.clock.clear(this.timer);this.loaded=true;this.resolve(true);
      }).catch(()=>{if(this.worker===worker)this.failed();});
      this.timer=this.clock.set(()=>this.failed(),45000);
      worker.onerror=worker.onmessageerror=()=>{if(this.worker===worker)this.failed();};
      worker.onmessage=({data})=>{
        if (this.worker!==worker) return;
        if (data.type==='ready') this.modelReady();
        else if (data.type==='error') this.failed();
        else if (data.id===this.turn) this.job?.result(data);
      };
    } catch {this.failed();}
    return task;
  }
  failed() {
    const error=this.job?.error;
    this.close();
    error?.();
  }
  async check(context) {
    // Exercise the complete path with generated silence, without requesting
    // permission or opening a microphone. Leave the decoder warm for the call.
    if (!await this.prepare(context)) return false;
    return new Promise(resolve=>{
      const end=ok=>{resolve(ok);this.cancel();};
      try {
        const silent=context.createConstantSource();
        silent.offset.value=0;
        const flush=this.listen(context,silent,true,data=>{
          if (data.type==='final') end(!data.text);
        },()=>end(false));
        this.job.test={flush,resolve,silent};
        silent.start();
      } catch {end(false);}
    });
  }
  listen(context,source,hold,result,error) {
    this.cancel();
    const id=++this.turn;
    const node=new this.env.AudioWorkletNode(context,'relay-speech-input',{
      channelCount:1,channelCountMode:'explicit',outputChannelCount:[1]
    });
    const job=this.job={node,source,result,error};
    const post=(action,chunk)=>{
      if (this.job===job) this.worker.postMessage({action,id,hold,chunk},chunk?[chunk.buffer]:[]);
    };
    node.onprocessorerror=()=>{if(this.job===job)this.failed();};
    node.port.onmessage=({data})=>{
      if (this.job!==job) return;
      this.clock.clear(job.first);
      if (data===null) post('finish');
      else {post('chunk',data);job.test?.flush();}
    };
    job.first=this.clock.set(()=>{if(this.job===job)this.failed();},4000);
    post('begin');
    // The worklet has a silent output to keep the graph running. Microphone
    // samples are never routed directly to the audio destination.
    source.connect(node);node.connect(context.destination);
    return ()=>{
      if (this.job!==job||job.finishing) return;
      job.finishing=true;
      node.port.postMessage('flush');
      job.deadline=this.clock.set(()=>{if(this.job===job)this.failed();},6000);
    };
  }
  cancel() {
    const job=this.job;
    if (!job) return;
    this.job=null;
    if (job.test) {
      try {job.test.silent.stop();} catch {}
      job.test.resolve(false);
    }
    this.clock.clear(job.first);this.clock.clear(job.deadline);
    try {job.source.disconnect(job.node);} catch {}
    job.node.port.onmessage=null;job.node.port.close();job.node.disconnect();
    this.worker?.postMessage({action:'cancel',id:this.turn});
  }
  close() {
    this.cancel();
    this.clock.clear(this.timer);this.resolve?.(false);
    this.worker?.terminate();
    this.worker=this.pending=this.resolve=this.modelReady=null;this.loaded=false;
  }
}
