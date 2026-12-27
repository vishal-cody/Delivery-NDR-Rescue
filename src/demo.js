import {readFileSync} from 'node:fs';
import {dates} from './understand.js';
import {reasons} from './agent.js';

const cities=['Mumbai','Chennai','Jaipur','Bengaluru','Delhi','Pune','Lucknow','Hyderabad'];
const shops=['Wakefit','Mamaearth','boAt','Snitch','Plum','Bewakoof','Sugar Cosmetics','The Souled Store'];
export function sample(i,reason,language,now) {
  const awb='DLV'+(840001+i);
  return {
    ndr_id:'NDR'+awb,awb,brand:shops[i%shops.length],
    reason_code:reason||reasons[i%5],address:{city:cities[i%cities.length]},
    attempted_at:new Date(now-3*60000).toISOString(),payment_mode:'COD',
    cod_amount:[1499,899,1249,649,2399][i%5],attempt_no:1+i%2,
    customer:{preferred_language:language||['en','ta','hi','en','hinglish'][i%5]}
  };
}

export async function seed(desk,{synthetic=false}={}) {
  if ([...desk.cases.values()].some(c=>c.tenant==='demo')) return;
  if (!synthetic && process.env.DEMO_PACK) {
    const rows=readFileSync(process.env.DEMO_PACK,'utf8').trim().split(/\r?\n/);
    for (const line of rows) desk.ingest(JSON.parse(line));
    return;
  }
  const clock=desk.now, current=clock();
  let at=current;
  desk.now=()=>at;
  const next=dates(current).at(-1);
  try {
    for (let i=35;i>=0;i--) {
      at=current-(i+1)*78000;
      const c=desk.ingest(sample(i,undefined,undefined,at));
      c.synthetic=true;
      desk.persist(c);
      const reply=async t=>{at+=Math.min(45000,i*10000); await desk.receive(c.id,t);};
      if (i===0) {
        at+=24000;
        await reply('I missed your call. Can we try again?');
        at+=19000;
        await reply(next+' shaam ko aana please');
      } else if (i===1) await reply('முகவரி தவறு. Flat 23, Lake Road, SBI ATM அருகில், பின்கோடு 60002');
      else if ([2,6,10,11].includes(i)) await reply('Please connect me to a person');
      else if (i===3) await reply('Can I pay by UPI?');
      else if (i===4) await reply('Subah aana');
      else if (i>=12 && i%4!==0) {
        const query=[next+' morning','House 10, Lake Road, near City Mall, PIN 600020','Return to seller','Send UPI link',next+' afternoon'][i%5];
        await reply(query);
        at+=i*31000;
        await reply('Yes');
      }
    }
  } finally {desk.now=clock;}
}
