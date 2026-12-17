const test = require('node:test');
const assert = require('node:assert');
process.env.DB_FILE = require('path').join(require('os').tmpdir(), `em-test-${process.pid}.db`);
const { tieredEnergy } = require('../src/billing');
const { DEFAULT_TARIFF } = require('../src/db');

test('tiered energy is progressive', () => {
  const r = tieredEnergy(6000, DEFAULT_TARIFF.tiers); // 1000@1.0 + 4000@1.4 + 1000@1.8
  assert.strictEqual(r.cost, 1000 + 5600 + 1800);
});
test('below first tier', () => assert.strictEqual(tieredEnergy(500, DEFAULT_TARIFF.tiers).cost, 500));
test('zero energy', () => assert.strictEqual(tieredEnergy(0, DEFAULT_TARIFF.tiers).cost, 0));
