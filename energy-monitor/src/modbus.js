// Real Modbus TCP source for Schneider meters.
// IMPORTANT: register maps below follow Schneider's published PM5000-series map (float32 big-endian,
// 0-based addresses = documented register - 1). Verify against YOUR meter's manual before going live,
// and add other series (iEM3xxx, PM8000, ...) as new entries in MAPS.
const ModbusRTU = require('modbus-serial');

const MAPS = {
  pm5000: {
    fc: 3,
    // [address, length(words), decoder, scale]
    kw:  [3059, 2, 'f32', 1],        // Total active power (kW)
    v:   [3019, 2, 'f32', 1],        // Voltage L-L average (V)
    i:   [3009, 2, 'f32', 1],        // Current average (A)
    pf:  [3083, 2, 'f32', 1],        // Total power factor
    hz:  [3109, 2, 'f32', 1],        // Frequency (Hz)
    kwh: [3203, 4, 'i64', 0.001],    // Active energy import (Wh -> kWh)
  },
};

const DEC = { f32: (b) => b.readFloatBE(0), i64: (b) => Number(b.readBigInt64BE(0)) };

// One connection per gateway host:port; requests are serialized per connection.
const clients = new Map();
async function client(host, port) {
  const key = `${host}:${port}`;
  let c = clients.get(key);
  if (!c) { c = { mb: new ModbusRTU(), queue: Promise.resolve() }; clients.set(key, c); }
  if (!c.mb.isOpen) { c.mb.setTimeout(2000); await c.mb.connectTCP(host, { port }); }
  return c;
}

async function poll(m) {
  const map = MAPS[m.model];
  if (!map) throw new Error(`unknown meter model ${m.model}`);
  const c = await client(m.host, m.port || 502);
  const run = async () => {
    c.mb.setID(m.unit_id);
    const out = {};
    for (const k of ['kw', 'v', 'i', 'pf', 'hz', 'kwh']) {
      const [addr, len, dec, scale] = map[k];
      const r = map.fc === 4 ? await c.mb.readInputRegisters(addr, len) : await c.mb.readHoldingRegisters(addr, len);
      out[k] = DEC[dec](r.buffer) * scale;
    }
    return out;
  };
  const p = c.queue.then(run, run);
  c.queue = p.catch(() => {});
  try { return await p; } catch (e) { try { c.mb.close(() => {}); } catch {} throw e; }
}

module.exports = { poll, MAPS };
