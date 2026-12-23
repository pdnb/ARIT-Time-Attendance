#!/usr/bin/env node
import { parseArgs } from 'node:util';
import { HipDevice } from './index.js';

const USAGE = `Usage: node cli.js <command> <host> [options]

  ping   <host>        check that the terminal speaks this protocol
  count  <host>        number of stored records
  name   <host> <id>   name of one employee
  logs   <host>        all records as CSV (--json for JSON)

  --port <n>   default 5005
  --id <n>     device ID set on the terminal, default 1
  --trace      print the bytes sent and received to stderr`;

let args;
try {
  args = parseArgs({
    allowPositionals: true,
    options: { port: { type: 'string', default: '5005' }, id: { type: 'string', default: '1' }, json: { type: 'boolean' }, trace: { type: 'boolean' } },
  });
} catch (e) {
  console.error(`${e.message}\n\n${USAGE}`);
  process.exit(2);
}
const { values, positionals: [command, host, id] } = args;
if (!['ping', 'count', 'name', 'logs'].includes(command) || !host || (command === 'name' && !/^\d+$/.test(id ?? ''))) {
  console.error(USAGE);
  process.exit(2);
}

let device;
try {
  device = await HipDevice.connect({
    host,
    port: Number(values.port),
    deviceId: Number(values.id),
    trace: values.trace ? (dir, bytes) => console.error(dir, bytes) : undefined,
  });
  if (command === 'ping') console.log('OK');
  if (command === 'count') console.log(await device.getRecordCount());
  if (command === 'name') console.log((await device.getName(Number(id))) ?? '(not found)');
  if (command === 'logs') {
    const records = await device.getRecords();
    if (values.json) console.log(JSON.stringify(records, null, 2));
    else console.log(['employee_id,local_time', ...records.map((r) => `${r.employeeId},${r.localTime}`)].join('\n'));
  }
} catch (e) {
  console.error(`${e.code ?? 'ERROR'}: ${e.message}`);
  process.exitCode = 1;
} finally {
  device?.close();
}
