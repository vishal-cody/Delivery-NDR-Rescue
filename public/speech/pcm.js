// One worklet per listening interval. Average mono input at the actual
// hardware clock into 16 kHz speech blocks. Outputs are always silent.
class SpeechInput extends AudioWorkletProcessor {
  constructor() {
    super();
    this.frames=new Float32Array(1280);
    this.phase=this.sum=this.count=this.index=0;
    this.port.onmessage=()=>{
      this.done=true;
      if (this.index) this.send();
      this.port.postMessage(null);
    };
  }
  send() {
    const block=this.frames.subarray(0,this.index);
    this.port.postMessage(block,[block.buffer]);
    this.index=0;
    this.frames=new Float32Array(1280);
  }
  process(inputs) {
    if (this.done) return false;
    const samples=inputs[0]?.[0];
    if (!samples) return true;
    for (let i=0;i<samples.length;i++) {
      this.sum+=samples[i];this.count++;
      this.phase+=16000;
      if (this.phase<sampleRate) continue;
      this.phase-=sampleRate;
      this.frames[this.index++]=this.sum/this.count;
      this.sum=this.count=0;
      if (this.index===this.frames.length) this.send();
    }
    return true;
  }
}
registerProcessor('relay-speech-input',SpeechInput);
