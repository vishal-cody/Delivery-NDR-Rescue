import {randomUUID} from 'node:crypto';
import {Desk} from './agent.js';
import {Store} from './store.js';
import {seed} from './demo.js';
import {Failure} from './tms.js';
import {normalize,optout} from './understand.js';

// Even a full room must let the customer stop contact. No checkout, new
// conversation, booking or other command is allowed through this exception.
// The normal chat ticket, room ownership and origin checks still apply.
function canExit(desk,path,b) {
  if (!b||typeof b!=='object') return false;
  const call=path.match(/^\/api\/cases\/([a-f0-9-]{36})\/call$/);
  if (call) return desk.voice.calls.canExit(call[1],b);
  const chat=path==='/api/chat';
  const id=chat?b.id:path.match(/^\/api\/cases\/([a-f0-9-]{36})$/)?.[1];
  const c=desk.cases.get(id);
  if (!c?.synthetic||c.tenant!=='demo'||c.evalOpened||desk.stopped(c)) return false;
  if (!chat&&b.command==='voice-miss'&&c.voice?.stage==='offered'&&Object.keys(b).length===1) return true;
  const keys=chat?['id','ticket','text','revision']:['command','text','owner','step','revision'];
  return (chat||b.command==='simulate')&&Object.keys(b).every(k=>keys.includes(k))&&
    typeof b.text==='string'&&b.text.length<=1500&&optout.test(normalize(b.text));
}

// Synthetic data and an isolated simulator per room.
export class Previews {
  constructor({now=Date.now,limit=16,ttl=30*60000}={}) {
    Object.assign(this,{now,limit,ttl});
    this.rooms=new Map();
  }
  clean(all=false) {
    for (const [token,room] of this.rooms) {
      if (room.opening || room.desk.queue.size) continue;
      if (all || room.last+this.ttl<this.now()) {
        this.rooms.delete(token);
        room.desk.store.db.close();
      }
    }
  }
  async create() {
    this.clean();
    if (this.rooms.size>=this.limit) throw new Failure(429);
    const token='preview_'+randomUUID();
    const room={desk:new Desk(new Store(),{now:this.now}),opening:true,last:this.now(),actions:0};
    this.rooms.set(token,room);
    try {await seed(room.desk,{synthetic:true});}
    catch (err) {this.rooms.delete(token);room.desk.store.db.close();throw err;}
    room.desk.preview=true;room.opening=false;
    return token;
  }
  async match(auth,chat,post,path,body) {
    this.clean();
    const room=chat?[...this.rooms.values()].find(r=>r.desk.cases.has(chat.id)):
      auth.startsWith('Bearer preview_')?this.rooms.get(auth.slice(7)):undefined;
    if (!room||room.opening) return;
    if (post && (!chat||chat.text!==undefined||chat.payment!==undefined)) {
      if (room.actions>=300) {
        if (!canExit(room.desk,path,body)) throw new Failure(429);
      } else {
        if (path==='/api/demo'&&room.desk.cases.size>=75) throw new Failure(429);
        room.actions++;
      }
    }
    room.last=this.now();
    if (!room.lastTick || room.lastTick+15000<room.last) {
      room.lastTick=room.last;
      await room.desk.tick();
    }
    return room.desk;
  }
}
