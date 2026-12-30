// The static Pages build keeps an isolated, disposable dataset in this tab.
import type { Alert, Device, Reading, Rules, Snapshot } from "./data";
const origins = [
  "gatt",
  "hplus",
  "id115",
  "mi-band",
  "health-connect",
  "apple-health",
];
const names = ["Pulseira", "Operador", "Paciente", "Aluno"];
const rates = [
  [72, 96, 85, 81, 80, 78],
  [96, 104, 86, 99, 76, 84],
  [71, 68, 77, 83, 72, 68],
  [126, 145, 134, 158, 111, 139],
];
const now = () => Math.floor(Date.now() / 1000);
let scenario = 0,
  serial = 0,
  spikeUntil = 0,
  sequence = 0;
let devices: Device[] = [],
  readings: Reading[] = [],
  events: Alert[] = [];
let rules: Rules;
let update: ((value: Snapshot) => void) | undefined;
function reset(index: number) {
  scenario = index;
  spikeUntil = 0;
  readings = [];
  events = [];
  rules = {
    hr_limit: 165,
    battery_limit: 15,
    silence_seconds: 300,
    stationary_minutes: 0,
  };
  devices = origins.map((protocol, i) => ({
    device_id: "sensor-0" + (i + 1),
    name: names[index] + " 0" + (i + 1),
    protocol,
    battery: [87, 69, 91, 64, 78, 90][i],
    steps: i === 0 ? undefined : [0, 7637, 4999, 8560, 2761, 5797][i],
    timestamp: 0,
    times: {},
    trend: [],
  }));
  const end = now();
  for (let n = 47; n >= 0; n--) tick(end - 2 * n);
}
function evaluate(at: number) {
  for (const d of devices) {
    const conditions: [Alert["kind"], number, number, boolean][] = [
      ["high_hr", d.hr_bpm!, rules.hr_limit, d.hr_bpm! > rules.hr_limit],
      [
        "battery",
        d.battery!,
        rules.battery_limit,
        d.battery! <= rules.battery_limit,
      ],
    ];
    for (const [kind, value, threshold, active] of conditions) {
      const existing = events.find(
        (a) => !a.resolved_at && a.kind === kind && a.device_id === d.device_id,
      );
      if (existing && !active) existing.resolved_at = at;
      if (active && !existing)
        events.unshift({
          id: ++serial,
          device_id: d.device_id,
          kind,
          value,
          threshold,
          opened_at: at,
          resolved_at: null,
          acknowledged_at: null,
        });
    }
  }
}
function tick(at: number) {
  sequence++;
  for (const d of devices) {
    const i = origins.indexOf(d.protocol);
    const wave =
      Math.sin(sequence * 0.35 + i) * 5 +
      Math.cos(sequence * 0.59 + i) * 3 +
      Math.random() * 7 -
      3.5;
    const hr_bpm =
      i === 3 && spikeUntil > at ? 178 : Math.round(rates[scenario][i] + wave);
    const row: Reading = {
      id: ++serial,
      timestamp: at,
      device_id: d.device_id,
      protocol: d.protocol,
      hr_bpm,
      battery: d.battery,
    };
    if (d.steps != null) row.steps = d.steps + (sequence % 3 === 0 ? 2 : 1);
    if (i > 3) row.spo2 = 97 + Math.floor(Math.random() * 3);
    d.trend = [...d.trend.slice(-47), hr_bpm];
    d.times = {
      hr_bpm: at,
      battery: at,
      ...(row.steps != null ? { steps: at } : {}),
      ...(row.spo2 ? { spo2: at } : {}),
    };
    d.timestamp = at;
    d.hr_bpm = hr_bpm;
    d.steps = row.steps;
    d.spo2 = row.spo2;
    readings.unshift(row);
  }
  readings.length = Math.min(readings.length, 2400);
  evaluate(at);
}
function publish() {
  update?.(
    structuredClone({
      now: now(),
      devices,
      rules,
      alerts: events.filter((a) => !a.resolved_at),
      deliveries: {},
      webhook: false,
    }),
  );
}
export function subscribe(next: (value: Snapshot) => void) {
  update = next;
  reset(0);
  publish();
  const timer = window.setInterval(() => {
    tick(now());
    publish();
  }, 2000);
  return () => {
    clearInterval(timer);
    update = undefined;
  };
}
export function action(path: string, method: string, body?: unknown): unknown {
  const [url, query] = path.split("?");
  const id = decodeURIComponent(url.split("/")[2] || "");
  if (url === "/history" || url === "/alerts") {
    const p = new URLSearchParams(query);
    const through = Number(p.get("through") ?? serial),
      offset = Number(p.get("offset")),
      limit = Number(p.get("limit"));
    const selected = p.get("device_id");
    const rows = (url === "/history" ? readings : events).filter(
      (r) => r.id <= through && (!selected || r.device_id === selected),
    );
    return structuredClone({
      items: rows.slice(offset, offset + limit),
      more: rows.length > offset + limit,
      through,
    });
  }
  if (url === "/preview/peak") {
    spikeUntil = spikeUntil > now() ? 0 : now() + 18;
    tick(now());
  } else if (url === "/preview/scenario") {
    reset(Number(body));
  } else if (url === "/rules") {
    rules = body as Rules;
    evaluate(now());
  } else if (url.startsWith("/alerts/")) {
    const alert = events.find((a) => a.id === Number(id));
    if (!alert || alert.resolved_at) throw Error("Alerta encerrado.");
    alert.acknowledged_at = now();
  } else if (url.startsWith("/devices/")) {
    if (method === "DELETE") {
      devices = devices.filter((d) => d.device_id !== id);
      readings = readings.filter((r) => r.device_id !== id);
      events = events.filter((a) => a.device_id !== id);
    } else {
      const device = devices.find((d) => d.device_id === id);
      if (device) device.name = (body as { name: string }).name;
    }
  } else throw Error("Disponível na instalação local.");
  publish();
  return {};
}
