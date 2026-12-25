import { DatabaseSync } from 'node:sqlite';
import { randomBytes, createCipheriv, createDecipheriv, createHmac, createHash } from 'node:crypto';
import { mkdirSync, existsSync, readFileSync, writeFileSync } from 'node:fs';

export function dataKey(env=process.env) {
  if (env.DATA_KEY) {
    if (!/^[a-f0-9]{64}$/i.test(env.DATA_KEY)) throw new Error('DATA_KEY must be 32 bytes in hex');
    return Buffer.from(env.DATA_KEY,'hex');
  }
  if (env.STORAGE_SECRET?.length>=32)
    return createHash('sha256').update('relay/v1:').update(env.STORAGE_SECRET).digest();
}
export function openStore() {
  const dir=process.env.DATA_DIR || 'data';
  mkdirSync(dir,{recursive:true});
  const path=dir+'/local.key';
  let key=dataKey()?.toString('hex');
  if (!key) {
    if (!existsSync(path)) writeFileSync(path,randomBytes(32).toString('hex'),{mode:0o600,flag:'wx'});
    key=readFileSync(path,'utf8').trim();
  }
  if (!/^[a-f0-9]{64}$/i.test(key)) throw new Error('DATA_KEY must be 32 bytes in hex');
  return new Store(dir+'/relay.sqlite',Buffer.from(key,'hex'));
}

export class Store {
  constructor(path=':memory:',key=randomBytes(32)) {
    this.key=key;
    this.backend='SQLite';
    this.available=true;
    this.db=new DatabaseSync(path);
    this.db.exec('PRAGMA journal_mode=WAL; CREATE TABLE IF NOT EXISTS vault (id TEXT PRIMARY KEY, value BLOB NOT NULL)');
    this.write=this.db.prepare('INSERT OR REPLACE INTO vault VALUES(?,?)');
    this.read=this.db.prepare('SELECT value FROM vault WHERE id=?');
    if (this.get('version')===undefined) this.put('version',1);
  }
  ref(value) {return createHmac('sha256',this.key).update(value).digest('hex');}
  put(id,obj) {
    const iv=randomBytes(12);
    const c=createCipheriv('aes-256-gcm',this.key,iv);
    c.setAAD(Buffer.from(id));
    const raw=Buffer.concat([c.update(JSON.stringify(obj),'utf8'),c.final()]);
    this.write.run(id,Buffer.concat([iv,c.getAuthTag(),raw]));
  }
  get(id) {
    const buf=this.read.get(id)?.value;
    if (!buf) return;
    const d=createDecipheriv('aes-256-gcm',this.key,buf.subarray(0,12));
    d.setAAD(Buffer.from(id));
    d.setAuthTag(buf.subarray(12,28));
    return JSON.parse(Buffer.concat([d.update(buf.subarray(28)),d.final()]).toString());
  }
  all() {
    return this.db.prepare("SELECT id FROM vault WHERE id LIKE 'case:%'").all().map(r=>this.get(r.id));
  }
  // SQLite statements commit synchronously. The PostgreSQL adapter replaces
  // this with a durable write barrier.
  async flush() {}
}
