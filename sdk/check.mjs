import { VitalSync } from "./typescript/index.ts";
import assert from "node:assert/strict";
const base = process.env.VITALSYNC_URL || "http://localhost:3082";
const source = new VitalSync(base, process.env.INGEST_KEY);
const hub = new VitalSync(base, process.env.API_KEY);
const device_id = "sdk-ts";
const start = Math.floor(Date.now() / 1000) - 1;
assert.equal((await source.send({ device_id, hr_bpm: 79 })).inserted, 1);
assert.equal(
  (
    await source.ble({
      device_id,
      protocol: "gatt",
      characteristic: "2a37",
      hex: "00 b2",
    })
  ).latest.hr_bpm,
  178,
);
assert.equal((await source.batch([{ device_id, steps: 10 }])).inserted, 1);
const { value } = await hub.alerts(device_id).next();
assert.equal((await hub.acknowledge(value.id)).acknowledged, true);
assert.equal((await hub.history(device_id).next()).value.steps, 10);
assert.ok(
  (await hub.session(start, start + 30, device_id)).readings.length >= 3,
);
assert.ok((await hub.snapshot()).devices.length);
