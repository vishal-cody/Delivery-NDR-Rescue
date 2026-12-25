import {randomUUID} from 'node:crypto';
import {Desk} from './agent.js';
import {Store} from './store.js';
import {seed} from './demo.js';
import {Failure} from './tms.js';

// Public judging sessions only have synthetic data and an isolated local agent.
// No shared tokens or transport / model / telephony credentials cross this boundary.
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
    room.opening=false;
    return token;
  }
  async match(auth,chat,post,path) {
    this.clean();
    const room=chat?[...this.rooms.values()].find(r=>r.desk.cases.has(chat.id)):
      auth.startsWith('Bearer preview_')?this.rooms.get(auth.slice(7)):undefined;
    if (!room||room.opening) return;
    if (post && (!chat||chat.text!==undefined)) {
      if (room.actions>=300 || (path==='/api/demo'&&room.desk.cases.size>=75)) throw new Failure(429);
      room.actions++;
    }
    room.last=this.now();
    if (!room.lastTick || room.lastTick+15000<room.last) {
      room.lastTick=room.last;
      await room.desk.tick();
    }
    return room.desk;
  }
}
