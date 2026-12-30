import { useState, useEffect } from "react";

export const preview = process.env.NEXT_PUBLIC_PREVIEW === "1";
export const protocols: Record<string, string> = {
  gatt: "BLE GATT",
  hplus: "HPlus",
  id115: "ID115",
  "mi-band": "Mi Band",
  "health-connect": "Health Connect",
  "apple-health": "Apple Health",
  "open-wearables": "Open Wearables",
  rest: "REST",
};
export const reasons = {
  high_hr: "Frequência alta",
  battery: "Bateria baixa",
  silence: "Sem sinal",
  stationary: "Sem novos passos",
};
export type Reading = {
  id: number;
  device_id: string;
  protocol: string;
  timestamp: number;
  hr_bpm?: number;
  battery?: number;
  steps?: number;
  spo2?: number;
};
export type Device = Omit<Reading, "id"> & {
  trend: number[];
  group?: string;
  person?: string;
  last_step_change?: number;
  times: Record<string, number>;
  name: string | null;
};
export type Alert = {
  id: number;
  device_id: string;
  kind: string;
  policy?: Rule;
  status?: string;
  threshold: number;
  value: number;
  opened_at: number;
  resolved_at: number | null;
  acknowledged_at: number | null;
};
export type Rules = {
  hr_limit: number;
  battery_limit: number;
  silence_seconds: number;
  stationary_minutes: number;
};
export type Snapshot = {
  now: number;
  devices: Device[];
  automations: Rule[];
  viewers: Viewer[];
  viewer?: string;
  mqtt: boolean;
  loss?: string;
  alerts: Alert[];
  rules: Rules;
  deliveries: Record<string, number>;
  webhook: boolean;
};
export type Page<T> = { items: T[]; more: boolean; through: number };
export const format = (n?: number) =>
  n == null ? "—" : n.toLocaleString("pt-BR", { maximumFractionDigits: 1 });
export const clock = (t: number) =>
  new Date(t * 1000).toLocaleTimeString("pt-BR");
export const stamp = (t: number) =>
  new Date(t * 1000).toLocaleString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
export const label = (d: Device) => d.name || d.device_id;
export function age(t: number, now: number) {
  const n = Math.max(0, Math.floor(now - t));
  return n < 5
    ? "agora"
    : n < 60
      ? "há " + n + " s"
      : n < 3600
        ? "há " + Math.floor(n / 60) + " min"
        : n < 86400
          ? "há " + Math.floor(n / 3600) + " h"
          : stamp(t);
}
export function describe(a: Alert) {
  const u =
    {
      high_hr: " bpm",
      battery: "%",
      silence: " s",
      stationary: " min",
    }[a.kind as keyof typeof reasons] ||
    units[a.policy?.conditions[0].metric ?? "hr_bpm"];
  return alertTitle(a) + " · " + format(a.value) + u;
}
export async function request<T>(
  path: string,
  method = "GET",
  body?: unknown,
  token?: string,
): Promise<T> {
  if (preview)
    return (await import("./preview")).action(path, method, body) as T;
  let res: Response;
  try {
    res = await fetch("/api/v1" + path, {
      method,
      headers: {
        Authorization: "Bearer " + (token ?? sessionStorage.getItem("key")),
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(10000),
    });
  } catch {
    throw Error(
      "Sem resposta do servidor. Confira sua conexão e tente novamente.",
    );
  }
  if (res.status === 401)
    throw Error("Chave inválida. Use a chave de acesso do painel.");
  if (res.status === 409)
    throw Error("O alerta já foi reconhecido ou encerrado.");
  if (res.status === 413)
    throw Error(
      "Mais de 10 mil registros. Reduza o intervalo ou escolha um dispositivo.",
    );
  if (res.status === 422)
    throw Error("Dados inválidos. Confira os campos e tente novamente.");
  if (!res.ok) throw Error("Falha ao concluir a operação. Tente novamente.");
  return res.json();
}
export function useHub(token: string, logout: () => void) {
  const [data, setData] = useState<Snapshot>();
  const [live, setLive] = useState(false);
  const [now, setNow] = useState(0);
  useEffect(() => {
    if (preview) {
      let stop: (() => void) | undefined;
      let closed = false;
      import("./preview").then(({ subscribe }) => {
        if (!closed)
          stop = subscribe((state) => {
            setData(state);
            setLive(true);
            setNow(state.now);
          });
      });
      return () => {
        closed = true;
        stop?.();
      };
    }
    let stopped = false,
      socket: WebSocket,
      retry: number,
      offset = 0,
      watchdog: number;
    function connect() {
      socket = new WebSocket(
        (location.protocol === "https:" ? "wss://" : "ws://") +
          location.host +
          "/api/v1/ws",
      );
      socket.onopen = () => socket.send(JSON.stringify({ token }));
      socket.onmessage = ({ data }) => {
        const state = JSON.parse(data) as Snapshot;
        offset = state.now - Date.now() / 1000;
        setData(state);
        setNow(state.now);
        setLive(true);
        clearTimeout(watchdog);
        watchdog = window.setTimeout(() => socket.close(), 23000);
      };
      socket.onclose = (e) => {
        if (stopped) return;
        clearTimeout(watchdog);
        setLive(false);
        if (e.code === 4401) return logout();
        retry = window.setTimeout(connect, 2200);
      };
    }
    connect();
    const timer = setInterval(() => setNow(Date.now() / 1000 + offset), 1000);
    return () => {
      stopped = true;
      clearInterval(timer);
      clearTimeout(watchdog);
      clearTimeout(retry);
      socket.close();
    };
  }, [token, logout]);
  return { data, live, now };
}

export const metrics = {
  hr_bpm: "Frequência",
  battery: "Bateria",
  steps: "Passos",
  spo2: "SpO₂",
};
export const ops = { gt: ">", gte: "≥", lt: "<", lte: "≤" };
export const units = {
  hr_bpm: " bpm",
  battery: "%",
  steps: " passos",
  spo2: "%",
};
export type Metric = keyof typeof metrics;
export type Condition = {
  metric: Metric;
  operator: keyof typeof ops;
  value: number;
};
export type Rule = {
  id: number;
  name: string;
  conditions: Condition[];
  device_id: string | null;
  group: string;
  duration: number;
  webhook: boolean;
  recipient: string;
};
export type Viewer = { id: number; name: string; group: string };
export type Session = { readings: Reading[]; alerts: Alert[] };
export type Driver = {
  model: string;
  firmware: string;
  metrics: Metric[];
  characteristic: string;
  hex: string;
};
export const alertTitle = (a: Alert) =>
  a.policy?.name || reasons[a.kind as keyof typeof reasons] || a.kind;
export const alertState = (a: Alert) =>
  a.status === "offline"
    ? "Dispositivo sem sinal"
    : a.status === "stale"
      ? "Sem leitura recente"
      : a.status === "cancelled"
        ? "Regra removida do dispositivo"
        : a.resolved_at
          ? "Encerrado"
          : "";
export const groupList = (data: Snapshot) =>
  Array.from(
    new Set(data.devices.map((d) => d.group || "").filter(Boolean)),
  ).sort();
