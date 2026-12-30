/** Stateless VitalSync client for fetch runtimes. Pass a server URL, never embed a key in a bundle. */
export type RecordInput = {
  device_id: string;
  protocol?: "health-connect" | "apple-health" | "open-wearables" | "rest";
  timestamp?: string | number;
  hr_bpm?: number;
  steps?: number;
  battery?: number;
  spo2?: number;
};
export type Packet = {
  device_id: string;
  protocol: string;
  characteristic: string;
  hex: string;
  timestamp?: string | number;
};
type Sample = {
  [K in "hr_bpm" | "spo2" | "steps" | "battery"]?: number | null;
} & {
  device_id: string;
  protocol: string;
  timestamp: number;
};
export type Reading = Sample & { id: number };
export type Device = Sample & {
  times: Record<string, number>;
  trend: number[];
  name: string | null;
  person?: string;
  group?: string;
};
export type Alert = {
  id: number;
  device_id: string;
  kind: string;
  status: string;
  opened_at: number;
  resolved_at: number | null;
  acknowledged_at: number | null;
  value: number;
  threshold: number;
};
export type Snapshot = { now: number; devices: Device[]; alerts: Alert[] };
export type Session = { readings: Reading[]; alerts: Alert[] };
type Receipt = {
  inserted: number;
  latest: Omit<Sample, "timestamp"> & { timestamp: string };
};
type Page<T> = { items: T[]; through: number; more: boolean };
export class VitalSync {
  #url: string;
  #key: string;
  constructor(server: string, key: string) {
    this.#url = server.replace(/\/+$/, "") + "/api/v1/";
    this.#key = key;
  }
  async #request<T>(path: string, body?: unknown): Promise<T> {
    const res = await fetch(this.#url + path, {
      method: body === undefined ? "GET" : "POST",
      redirect: "error",
      signal: AbortSignal.timeout(15000),
      headers: {
        Authorization: "Bearer " + this.#key,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
    });
    if (!res.ok) throw Error("VitalSync HTTP " + res.status);
    return res.json() as Promise<T>;
  }
  send(reading: RecordInput) {
    return this.#request<Receipt>("telemetry/health-connect", {
      protocol: "rest",
      ...reading,
    });
  }
  batch(records: RecordInput[]) {
    return this.#request<Receipt>("telemetry/batch", { records });
  }
  ble(packet: Packet) {
    return this.#request<Receipt>("telemetry/ble", packet);
  }
  snapshot() {
    return this.#request<Snapshot>("snapshot");
  }
  history(device?: string) {
    return this.#pages<Reading>("history", device);
  }
  alerts(device?: string) {
    return this.#pages<Alert>("alerts", device);
  }
  async *#pages<T>(path: string, device?: string): AsyncGenerator<T> {
    const params = new URLSearchParams({ limit: "500" });
    if (device) params.set("device_id", device);
    let offset = 0;
    while (true) {
      const page = await this.#request<Page<T>>(path + "?" + params);
      yield* page.items;
      if (!page.more) return;
      offset += page.items.length;
      params.set("through", String(page.through));
      params.set("offset", String(offset));
    }
  }
  acknowledge(id: number) {
    if (!Number.isSafeInteger(id) || id <= 0) throw Error("Invalid alert ID");
    return this.#request<{ acknowledged: boolean }>(
      "alerts/" + id + "/ack",
      {},
    );
  }
  session(start: number, end: number, device?: string) {
    const params = new URLSearchParams({
      start: String(start),
      end: String(end),
    });
    if (device) params.set("device_id", device);
    return this.#request<Session>("session?" + params);
  }
}
