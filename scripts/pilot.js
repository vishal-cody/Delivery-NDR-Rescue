// Loopback-only rehearsal, isolated from hosted storage and transport credentials.
import {randomBytes} from 'node:crypto';
for (const key of ['TMS_API_KEY','DATABASE_URL','DEMO_PACK','STORAGE_SECRET','DATA_KEY','OPS_TOKEN','RENDER_GIT_COMMIT',
  'TWILIO_ACCOUNT_SID','TWILIO_AUTH_TOKEN','TWILIO_FROM','VOICE_CONSENTS','ELEVENLABS_API_KEY'])
  delete process.env[key];
const rooms=!process.argv.includes('--desk');
Object.assign(process.env,{HOST:'127.0.0.1',PORT:process.env.PILOT_PORT||'8796',DATA_DIR:'data/phase2',
  PUBLIC_DEMO:String(rooms),VOICE_ENABLED:'false',ENABLE_EVAL:'true',
  PROVIDER_DEMO_ENABLED:process.env.PROVIDER_DEMO_ENABLED||'true'});
if (rooms) process.env.OPS_TOKEN=randomBytes(32).toString('hex');
if (process.argv.includes('--offline')) {
  process.env.AI_PROVIDER='local';
  process.env.PROVIDER_DEMO_ENABLED='false';
  delete process.env.ELEVENLABS_VOICE_ID;
}
const {launch}=await import('../src/server.js');
await launch();
