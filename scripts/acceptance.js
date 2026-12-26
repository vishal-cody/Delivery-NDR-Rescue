import {Desk} from '../src/agent.js';
import {Store} from '../src/store.js';
import {matches,Transport} from '../src/tms.js';
import {api} from '../src/server.js';
import {once} from 'node:events';
import {dates} from '../src/understand.js';
import assert from 'node:assert/strict';

// Shared by the disposable-tenant smoke test and the offline contract fixture.
export async function checkWrites({key,target,only,skipAwb,request=fetch,record=console.log,gate}) {
  let dropped=false;
  const tms=new Transport(key,{gate,request:async(url,init)=>{
    const r=await request(url,init);
    if (!dropped && init.method==='POST' && url.endsWith('/reattempt') && r.ok) {
      dropped=true;
      await r.arrayBuffer();
      throw new Error('Simulated connection loss after commit');
    }
    return r;
  }});
  const store=new Store(), desk=new Desk(store,{makeClient:()=>tms});
  const choices=[
    ['CUSTOMER_NOT_REACHABLE',dates(Date.now()).at(-1)+' shaam ko','reattempt','Haan, kar do'],
    ['ADDRESS_ISSUE','முகவரி தவறு. Flat 21, Lotus Road, near City Library, PIN 999999','address_update','ஆம், சரி'],
    ['COD_NOT_READY','ऑनलाइन भुगतान का लिंक भेजें','prepaid','हाँ'],
    ['CUSTOMER_REFUSED','I never placed this order. Please return it.','rto','Yes, confirm'],
    ['FUTURE_DELIVERY_REQUESTED','STOP','opt_out']
  ];
  const server=target?null:api(desk,{evalOn:true,token:'local-test-only'});
  if (server) {
    server.listen(0,'127.0.0.1');
    await once(server,'listening');
  }
  const origin=target||'http://127.0.0.1:'+server.address().port;
  const hook=async(path,body)=>{
    const res=await fetch(origin+'/api/eval/conversations'+path,{
      method:'POST',redirect:'error',signal:AbortSignal.timeout(150000),
      headers:{'Content-Type':'application/json'},body:JSON.stringify(body)
    });
    assert.ok(res.ok,'Evaluator returned HTTP '+res.status);
    const data=await res.json();
    assert.ok(data.messages.length && data.messages.every(m=>typeof m.text==='string'));
    return data;
  };
  try {
    const page=(await tms.pages().next()).value;
    for (const [reason,text,expected,confirm] of choices) {
      if (only && only!==expected) continue;
      let event,before;
      for (const row of page) {
        if (row.reason_code!==reason || row.awb===skipAwb) continue;
        const s=await tms.read(row.awb);
        if (s.status==='NDR' && !s.opted_out && s.timeline.length===1 && s.timeline[0].event==='DELIVERY_FAILED') {
          event=row;before=s;break;
        }
      }
      assert.ok(event,'No untouched matching shipment on first page');
      const {conversation_id:id}=await hook('',{awb:event.awb,tms_api_key:key});
      const c=server?desk.get(id):null;
      const send=text=>hook('/'+id+'/messages',{text});
      const answer=await send(text);
      if (expected==='address_update') {
        assert.ok(answer.messages.some(m=>/சேவை|குறியீடு/.test(m.text)),'Expected a Tamil coverage warning');
        if (c) assert.equal(c.proposal,null);
        await send(event.address.pincode);
      }
      if (expected!=='opt_out') {
        if (c) assert.equal(c.state,'confirm');
        const pending=await tms.read(event.awb);
        assert.equal(pending.timeline.length,before.timeline.length,'Unexpected event before confirmation');
        await send(confirm);
      }
      const after=await tms.read(event.awb);
      const delta=after.timeline.length-before.timeline.length;
      const payload=expected==='reattempt'?{date:text.split(' ')[0],slot:'evening'}:
        expected==='address_update'?{line1:'Flat 21, Lotus Road',landmark:'City Library',
          city:event.address.city,pincode:event.address.pincode}:{};
      const verified=matches({action:expected,payload},after) && (!c || c.operations[0]?.phase==='verified');
      record(expected,verified?'verified':'failed','timeline delta',delta,'receipt',after.timeline.at(-1).event);
      assert.ok(verified,'The independent TMS read did not confirm '+expected);
      assert.equal(delta,1);
      if (server && expected==='reattempt') assert.equal(dropped,true);
    }
  } finally {
    server?.close();
    store.db.close();
  }
}
