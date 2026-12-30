// The static Pages build keeps an isolated, disposable dataset in this tab.
import { catalog, decode } from "./lab-preview";
import type {
  Rule,
  Viewer,
  Alert,
  Device,
  Reading,
  Rules,
  Snapshot,
} from "./data";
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
let loss = "live",
  automations: Rule[] = [],
  viewers: Viewer[] = [];
const pending = new Map<string, number>();
let update: ((value: Snapshot) => void) | undefined;
function reset(index: number) {
  scenario = index;
  loss = "live";
  automations = [];
  viewers = [];
  pending.clear();
  spikeUntil = 0;
  readings = [];
  events = [];
  rules = {
    hr_limit: 165,
    battery_limit: 15,
    silence_seconds: 10,
    stationary_minutes: 0,
  };
  devices = origins.map((protocol, i) => ({
    device_id: "sensor-0" + (i + 1),
    group: i < 3 ? "Equipe A" : "Equipe B",
    person: "ID 0" + (i + 1),
    name: names[index] + " 0" + (i + 1),
    protocol,
    battery: [87, 69, 91, 64, 78, 90][i],
    steps: i === 0 ? undefined : [0, 7637, 4999, 8560, 2761, 5797][i],
    timestamp: 0,
    times: {},
    trend: [],
  }));
  const end = now();
  for (let n = 95; n >= 0; n--) {
    if (n === 72) spikeUntil = end - 124;
    if (n === 67) loss = "stale";
    if (n === 58) loss = "offline";
    if (n === 44) loss = "live";
    tick(end - 2 * n);
  }
  spikeUntil = 0;
}
function evaluate(at: number) {
  for (const d of devices) {
    const offline = at - d.timestamp >= rules.silence_seconds;
    function evaluateOne(
      kind: string,
      value: number,
      threshold: number,
      active: boolean,
      missing: boolean,
      policy?: Rule,
    ) {
      const existing = events.find(
        (a) => !a.resolved_at && a.kind === kind && a.device_id === d.device_id,
      );
      const status =
        kind !== "silence" && offline
          ? "offline"
          : missing
            ? "stale"
            : active
              ? "active"
              : "resolved";
      const key = d.device_id + "/" + kind;
      if (status !== "active") pending.delete(key);
      if (existing) {
        existing.status = status;
        if (status === "resolved") existing.resolved_at = at;
      } else if (status === "active") {
        if (policy?.duration) {
          if (!pending.has(key)) pending.set(key, at);
          if (at - pending.get(key)! < policy.duration) return;
          pending.delete(key);
        }
        events.unshift({
          id: ++serial,
          device_id: d.device_id,
          kind,
          value,
          threshold,
          status,
          policy,
          opened_at: at,
          resolved_at: null,
          acknowledged_at: null,
        });
      }
    }
    const stale = (k: string) =>
      at - (d.times[k] ?? 0) >= rules.silence_seconds;
    evaluateOne(
      "high_hr",
      d.hr_bpm!,
      rules.hr_limit,
      d.hr_bpm! > rules.hr_limit,
      stale("hr_bpm"),
    );
    evaluateOne(
      "battery",
      d.battery!,
      rules.battery_limit,
      d.battery! <= rules.battery_limit,
      stale("battery"),
    );
    evaluateOne(
      "silence",
      at - d.timestamp,
      rules.silence_seconds,
      offline,
      false,
    );
    const mins = Math.floor((at - (d.last_step_change ?? at)) / 60);
    evaluateOne(
      "stationary",
      mins,
      rules.stationary_minutes,
      !!rules.stationary_minutes && mins >= rules.stationary_minutes,
      !!rules.stationary_minutes && stale("steps"),
    );
    for (const a of events) {
      if (
        a.device_id === d.device_id &&
        a.policy &&
        !a.resolved_at &&
        (!automations.some((r) => a.policy?.id === r.id) ||
          (a.policy.group && a.policy.group !== d.group))
      ) {
        a.resolved_at = at;
        a.status = "cancelled";
      }
    }
    for (const policy of automations) {
      const kind = "rule-" + policy.id;
      if (
        (policy.group && policy.group !== d.group) ||
        (policy.device_id && policy.device_id !== d.device_id)
      ) {
        pending.delete(d.device_id + "/" + kind);
        continue;
      }
      const tests = policy.conditions;
      const match = tests.every((c) => {
        const x = d[c.metric]!,
          y = c.value;
        return { gt: x > y, gte: x >= y, lt: x < y, lte: x <= y }[c.operator];
      });
      evaluateOne(
        kind,
        d[tests[0].metric]!,
        tests[0].value,
        match,
        tests.some((c) => stale(c.metric)),
        policy,
      );
    }
  }
}
function tick(at: number, goal?: string) {
  sequence++;
  for (const d of devices) {
    const i = origins.indexOf(d.protocol);
    if (i === 3 && loss === "offline") continue;
    if (i === 3 && loss === "stale") {
      d.timestamp = at;
      d.times.battery = at;
      readings.unshift({
        id: ++serial,
        device_id: d.device_id,
        timestamp: at,
        protocol: d.protocol,
        battery: d.battery,
      });
      continue;
    }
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
    if (d.steps != null)
      row.steps =
        d.device_id === goal ? 10000 : d.steps + (sequence % 3 === 0 ? 2 : 1);
    if (i > 3) row.spo2 = 97 + Math.floor(Math.random() * 3);
    if (d.steps !== row.steps) d.last_step_change = at;
    if (at - (d.times.hr_bpm || 0) >= rules.silence_seconds) d.trend = [];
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
      loss,
      automations,
      viewers,
      mqtt: false,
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
  if (url === "/drivers") return catalog;
  if (url === "/decode") return decode(body as Parameters<typeof decode>[0]);
  if (url === "/session") {
    const p = new URLSearchParams(query),
      start = Number(p.get("start")),
      end = Number(p.get("end")),
      selected = p.get("device_id");
    return structuredClone({
      readings: readings
        .filter(
          (r) =>
            (!selected || r.device_id === selected) &&
            r.timestamp >= start &&
            r.timestamp <= end,
        )
        .reverse(),
      alerts: events
        .filter(
          (a) =>
            (!selected || a.device_id === selected) &&
            a.opened_at <= end &&
            (!a.resolved_at || a.resolved_at >= start),
        )
        .reverse(),
    });
  }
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
  if (url === "/preview/loss") {
    loss = String(body);
    if (loss === "live") spikeUntil = 0;
    tick(now());
  } else if (url === "/automations") {
    automations.push({ ...(body as Rule), id: ++serial });
    evaluate(now());
  } else if (url.startsWith("/automations/")) {
    automations = automations.filter((a) => a.id !== Number(id));
    evaluate(now());
  } else if (url === "/viewers") {
    viewers.push({ ...(body as Viewer), id: ++serial });
  } else if (url.startsWith("/viewers/")) {
    viewers = viewers.filter((v) => v.id !== Number(id));
  } else if (url === "/preview/goal") {
    // Keep the simulated goal in the same history as all other readings.
    const device = devices.find((d) => d.device_id === body);
    if (
      device &&
      device.steps != null &&
      device.steps < 10000 &&
      (device.protocol !== "mi-band" || loss === "live")
    ) {
      tick(now(), device.device_id);
    }
  } else if (url === "/preview/peak") {
    loss = "live";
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
      if (device) Object.assign(device, body);
      evaluate(now());
    }
  } else throw Error("Disponível na instalação local.");
  publish();
  return {};
}
