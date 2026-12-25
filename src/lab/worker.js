import {parentPort,workerData} from 'node:worker_threads';
import {challenges} from './cases.js';
import {replay,parsePack} from './replay.js';

const rows=workerData?parsePack(workerData):challenges;
parentPort.postMessage(await replay(rows));
