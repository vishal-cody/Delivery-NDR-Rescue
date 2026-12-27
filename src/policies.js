import {readFileSync} from 'node:fs';
import {Failure} from './tms.js';
import {languages} from './words.js';
import {defaults,validateAdvance} from './payments.js';

export const brands=JSON.parse(readFileSync(new URL('../brands.json',import.meta.url)));
const actions=['reattempt','address_update','prepaid','rto'];
function valid(values,allowed) {
  return Array.isArray(values) && values.length>0 && values.length<=allowed.length &&
    new Set(values).size===values.length && values.every(v=>allowed.includes(v));
}
function scopeKey(tenant) {return 'policies:'+tenant;}

export class Policies {
  constructor(store) {
    this.store=store;
    this.byTenant=new Map();
  }
  entries(tenant) {
    if (!this.byTenant.has(tenant)) this.byTenant.set(tenant,new Map(this.store.get(scopeKey(tenant))||[]));
    return this.byTenant.get(tenant);
  }
  get(tenant,brand) {
    const preset=Object.hasOwn(brands,brand)?brands[brand]:{};
    const value=this.entries(tenant).get(brand)||
      {...brands.default,...(tenant!=='demo'&&preset.advance?{}:preset),version:0};
    return {...value,advance:{...defaults,...value.advance}};
  }
  list(tenant,cases) {
    const names=new Set([...Object.keys(brands).filter(b=>tenant==='demo'||!brands[b].advance),...cases.map(c=>c.brand)]);
    return Object.fromEntries([...names].sort().map(b=>[b,this.get(tenant,b)]));
  }
  async set(tenant,brand,rule,now) {
    if (!rule || !['warm','concise'].includes(rule.tone) || !valid(rule.actions,actions) ||
        !valid(rule.languages,languages) || brand==='default') throw new Failure(422);
    const current=this.get(tenant,brand);
    if (rule.version!==current.version) throw new Failure(409);
    const next={tone:rule.tone,actions:[...rule.actions],languages:[...rule.languages],
      advance:validateAdvance(rule.advance===undefined?current.advance:rule.advance),
      version:current.version+1,changed:now};
    if (next.advance.mode!=='allow'&&!next.actions.includes('prepaid')) throw new Failure(422);
    const entries=this.entries(tenant);
    entries.set(brand,next);
    this.store.put(scopeKey(tenant),[...entries]);
    await this.store.flush();
    return next;
  }
}
