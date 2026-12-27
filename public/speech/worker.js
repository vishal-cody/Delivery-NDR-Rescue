import {openEnglish} from './engine.js';

let model,turn,id;
function cancel() {
  turn?.close();turn=null;
}
function fail() {
  self.postMessage({type:'error',id});
  self.close();
}
self.onmessage=({data})=>{
  try {
    if (data.action==='begin') {
      cancel();id=data.id;turn=model.begin(data.hold);
      return;
    }
    if (data.id!==id||!turn) return;
    if (data.action==='cancel') return cancel();
    const result=data.action==='finish'?turn.finish():turn.feed(data.chunk);
    if (!result) return;
    if (result.type==='final') cancel();
    self.postMessage({id,...result});
  } catch {fail();}
};

try {
  const url=new URL('./en-0.15.bin',import.meta.url);
  model=await openEnglish(await fetch(url,{cache:'force-cache',credentials:'omit',redirect:'error'}));
  self.postMessage({type:'ready'});
} catch {fail();}
