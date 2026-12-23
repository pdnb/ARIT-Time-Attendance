import assert from 'node:assert/strict';
import { test } from 'node:test';
import { citizenHash, citizenId, isCitizenId } from '../lib/citizenId.ts';
import { maskCitizen } from '../lib/format.ts';
import { testCitizen } from './mock-sso.ts';

const KEY = 'k'.repeat(64);

test('reads every usual spelling and checks the last digit', () => {
  const id = testCitizen(1);
  const dashed = id.replace(/^(.)(.{4})(.{5})(..)(.)$/, '$1-$2-$3-$4-$5');
  const thai = id.replace(/\d/g, (d: string) => String.fromCharCode(0x0e50 + Number(d)));
  for (const v of [id, dashed, dashed.replaceAll('-', ' '), dashed.replaceAll('-', '–'), thai, ` ${id}\u200b`]) assert.equal(citizenId(v), id);
  assert.ok(isCitizenId(id));
  assert.ok(isCitizenId('1101700230708')); // the check digit worked out by hand: 11 - 146 % 11 = 8
  const wrong = id.slice(0, 12) + ((Number(id[12]) + 1) % 10);
  for (const v of ['', wrong, id.slice(1), `${id}0`, `A${id.slice(1)}`]) assert.equal(isCitizenId(v), false);
});

test('the stored value depends on the key, and is refused without a proper one', (t) => {
  t.after(() => { delete process.env.CITIZEN_ID_KEY; });
  const id = testCitizen(1);
  delete process.env.CITIZEN_ID_KEY;
  assert.throws(() => citizenHash(id), /CITIZEN_ID_KEY/);
  process.env.CITIZEN_ID_KEY = 'short';
  assert.throws(() => citizenHash(id), /CITIZEN_ID_KEY/);
  process.env.CITIZEN_ID_KEY = KEY;
  const one = citizenHash(id);
  assert.match(one, /^[0-9a-f]{64}$/);
  assert.equal(citizenHash(id), one);
  assert.notEqual(citizenHash(testCitizen(2)), one);
  process.env.CITIZEN_ID_KEY = 'z'.repeat(64);
  assert.notEqual(citizenHash(id), one);
});

test('shows only the last four digits', () => assert.equal(maskCitizen('1234'), 'x-xxxx-xxxx1-23-4'));
