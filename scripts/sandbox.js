import {checkWrites} from './acceptance.js';

const key=process.env.TMS_API_KEY;
if (!key || process.env.ALLOW_SANDBOX_WRITES!=='yes') throw new Error('Set a dedicated test tenant and ALLOW_SANDBOX_WRITES=yes');
const target=process.env.RELAY_TEST_ORIGIN;
if (target && (!target.startsWith('https://') || new URL(target).origin!==target))
  throw new Error('Use an approved HTTPS origin without a trailing slash for RELAY_TEST_ORIGIN');
const only=process.argv[2];
if (only && !['reattempt','address_update','prepaid','rto','opt_out'].includes(only))
  throw new Error('Choose a supported outcome');
await checkWrites({key,target,only,skipAwb:process.env.SKIP_TEST_AWB});
