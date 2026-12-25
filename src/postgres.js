import {randomUUID} from 'node:crypto';
import {Store,openStore,dataKey} from './store.js';
import {Failure} from './tms.js';

// The single-process desk reads an in-memory encrypted mirror. PostgreSQL is
// authoritative. Never release an external write before the journal is durable.
export async function attachDatabase(client,key) {
  const store=new Store(':memory:',key);
  const generation=randomUUID();
  try {
    await client.query('BEGIN');
    await client.query('CREATE TABLE IF NOT EXISTS relay_vault (id TEXT PRIMARY KEY, body BYTEA NOT NULL)');
    await client.query('CREATE TABLE IF NOT EXISTS relay_writer (slot INTEGER PRIMARY KEY, generation TEXT NOT NULL)');
    await client.query('INSERT INTO relay_writer VALUES (1,$1) ON CONFLICT(slot) DO UPDATE SET generation=EXCLUDED.generation',[generation]);
    const {rows}=await client.query('SELECT id,body FROM relay_vault');
    for (const row of rows) store.write.run(row.id,row.body);
    if (!rows.length) await client.query('INSERT INTO relay_vault VALUES ($1,$2)',['version',Buffer.from(store.read.get('version').value)]);
    if (store.get('version')!==1) throw new Error('Unexpected database version');
    await client.query('COMMIT');
  } catch {
    await client.query('ROLLBACK').catch(()=>{});
    store.db.close();
    throw new Error('Database unavailable or incorrect DATA_KEY');
  }

  const dirty=new Map();
  let queue=Promise.resolve();
  store.backend='PostgreSQL';
  const localPut=store.put.bind(store);
  store.put=(id,obj)=>{
    localPut(id,obj);
    dirty.set(id,Buffer.from(store.read.get(id).value));
  };
  async function save() {
    if (!dirty.size) return;
    const entries=[...dirty];
    try {
      await client.query('BEGIN');
      const {rows}=await client.query('SELECT generation FROM relay_writer WHERE slot=1 FOR UPDATE');
      // A rolling deployment can briefly overlap. The previous process must
      // never overwrite work that the new process already loaded.
      if (rows[0]?.generation!==generation) throw new Error('Stale writer');
      for (let i=0;i<entries.length;i+=100) {
        const batch=entries.slice(i,i+100);
        const params=batch.map((_,j)=>`($${j*2+1}, $${j*2+2})`).join(',');
        await client.query('INSERT INTO relay_vault (id,body) VALUES '+params+
          ' ON CONFLICT (id) DO UPDATE SET body=EXCLUDED.body',batch.flat());
      }
      await client.query('COMMIT');
      for (const [id,data] of entries) if (dirty.get(id)===data) dirty.delete(id);
      store.available=true;
    } catch {
      await client.query('ROLLBACK').catch(()=>{});
      store.available=false;
      throw new Failure(503,'State unavailable');
    }
  }
  store.flush=()=>{
    const current=queue.then(save);
    queue=current.catch(()=>{});
    return current;
  };
  return store;
}

export async function openVault() {
  if (!process.env.DATABASE_URL) return openStore();
  if (!dataKey()) throw new Error('Set a persistent database key');
  const {Client}=await import('pg');
  const client=new Client({
    connectionString:process.env.DATABASE_URL,
    connectionTimeoutMillis:10000, statement_timeout:12000,
    application_name:'relay-pilot',keepAlive:true
  });
  // A managed host restarts the process and reloads the encrypted mirror.
  client.on('error',()=>{console.error('Storage connection lost');process.exit(1);});
  try {
    await client.connect();
    return await attachDatabase(client,dataKey());
  } catch {
    await client.end().catch(()=>{});
    throw new Error('Could not open PostgreSQL. Check DATABASE_URL and DATA_KEY.');
  }
}
