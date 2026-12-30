import { useEffect, useMemo, useRef, useState } from "react";
import {
  Play,
  Pause,
  RotateCcw,
  Radio,
  Activity,
  Timer,
  ChevronRight,
} from "lucide-react";
import {
  type Session,
  type Snapshot,
  type Reading,
  type Metric,
  metrics,
  units,
  request,
  clock,
  label,
  stamp,
  format,
  alertTitle,
} from "./data";
import { useTask } from "./ui";

const colors = [
  "var(--lime)",
  "var(--cyan)",
  "var(--coral)",
  "#aa91ff",
  "#ed975d",
  "#62c28a",
];
function paths(
  rows: Reading[],
  start: number,
  end: number,
  quiet: number,
  metric: Metric,
) {
  let d = "",
    last = -Infinity;
  const values = rows.map((r) => r[metric]!);
  const min = Math.min(...values),
    max = Math.max(...values);
  const low = metric === "hr_bpm" ? Math.min(min, 55) : min;
  const high = metric === "hr_bpm" ? Math.max(max, 170) : max;
  // Each session contains at most 10,000 rows. Keep brief spikes and signal gaps.
  for (let i = 0; i < rows.length; i++) {
    const t = rows[i].timestamp,
      x = (1000 * (t - start)) / (end - start);
    const y = high === low ? 38 : 68 - ((values[i] - low) / (high - low)) * 58;
    d +=
      (t - last >= quiet ? "M" : "L") +
      x.toFixed(2) +
      " " +
      y.toFixed(2) +
      "h.2";
    last = t;
  }
  return d;
}
function latest(rows: Reading[], time: number) {
  let a = 0,
    b = rows.length;
  while (a < b) {
    const m = (a + b) >>> 1;
    if (rows[m].timestamp <= time) a = m + 1;
    else b = m;
  }
  return rows[a - 1];
}
const localInput = (t: number) =>
  new Date((t - new Date(t * 1000).getTimezoneOffset() * 60) * 1000)
    .toISOString()
    .slice(0, 19);

export function Replay({ data }: { data: Snapshot }) {
  const [record, setRecord] = useState<Session>(),
    [speed, setSpeed] = useState(2),
    [playing, setPlay] = useState(false);
  const [from, setFrom] = useState(0),
    [to, setTo] = useState(1),
    [cursor, setCursor] = useState(0);
  const [metric, setMetric] = useState<Metric>("hr_bpm");
  const [device, setDevice] = useState("");
  const [until, setUntil] = useState(""),
    [minutes, setMinutes] = useState(5);
  const { busy, run, error } = useTask();
  const anchor = useRef(0);
  const timeout = data.rules.silence_seconds;
  function load() {
    setPlay(false);
    setRecord(undefined);
    run(async () => {
      const end = until
          ? new Date(until).getTime() / 1000
          : Math.ceil(data.now),
        start = end - minutes * 60;
      const res = await request<Session>(
        "/session?start=" +
          start +
          "&end=" +
          end +
          (device ? "&device_id=" + encodeURIComponent(device) : ""),
      );
      const first = res.readings[0]?.timestamp ?? start;
      const beginning = Math.min(first, res.alerts[0]?.opened_at ?? first);
      const pos = Math.min(end - 1, Math.max(start, beginning));
      setFrom(pos);
      setTo(end);
      setCursor(pos);
      setRecord(res);
    });
  }
  useEffect(() => {
    load();
  }, []);
  useEffect(() => {
    if (!playing) return;
    let handle = 0;
    const base = cursor;
    anchor.current = performance.now();
    let last = 0;
    function next(t: number) {
      if (t - last > 32) {
        last = t;
        const at = Math.min(to, base + ((t - anchor.current) * speed) / 1000);
        setCursor(at);
        if (at >= to) {
          setPlay(false);
          return;
        }
      }
      handle = requestAnimationFrame(next);
    }
    handle = requestAnimationFrame(next);
    return () => cancelAnimationFrame(handle);
  }, [playing, speed, to]);
  const tracks = useMemo(() => {
    const groups = new Map<string, Reading[]>();
    for (const r of record?.readings || []) {
      if (!groups.has(r.device_id)) groups.set(r.device_id, []);
      groups.get(r.device_id)!.push(r);
    }
    return Array.from(groups)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([id, all]) => {
        const rows = all.filter((r) => r[metric] != null);
        return { id, rows, all, path: paths(rows, from, to, timeout, metric) };
      });
  }, [record, from, to, timeout, metric]);
  const percent = ((cursor - from) / (to - from)) * 100;
  const at = (t: number) => {
    setPlay(false);
    setCursor(Math.max(from, Math.min(t, to)));
  };
  const names = new Map(data.devices.map((d) => [d.device_id, label(d)]));
  return (
    <section className="panel sheet session">
      <form
        className="query"
        onSubmit={(e) => {
          e.preventDefault();
          load();
        }}
      >
        <label>
          Dispositivo
          <select value={device} onChange={(e) => setDevice(e.target.value)}>
            <option value="">Todos</option>
            {data.devices.map((d) => (
              <option key={d.device_id} value={d.device_id}>
                {label(d)}
              </option>
            ))}
          </select>
        </label>
        <label>
          Intervalo
          <select value={minutes} onChange={(e) => setMinutes(+e.target.value)}>
            {[1, 5, 15, 60, 360, 1440].map((n) => (
              <option value={n} key={n}>
                {n >= 60 ? n / 60 + " h" : n + " min"}
              </option>
            ))}
          </select>
        </label>
        <label>
          Até · deixe vazio para agora
          <input
            type="datetime-local"
            step="1"
            max={localInput(data.now)}
            value={until}
            onChange={(e) => setUntil(e.target.value)}
          />
        </label>
        <button className="btn" disabled={busy}>
          <RotateCcw />
          Carregar
        </button>
      </form>
      {error && <p role="alert">{error}</p>}
      {busy ? (
        <p>Carregando sessão…</p>
      ) : !tracks.length ? (
        <p>
          Sem amostras neste intervalo. Escolha outro período ou dispositivo.
        </p>
      ) : (
        <>
          <div className="between flex-wrap gap-3">
            <div>
              <h2>
                <Activity /> {clock(cursor)}
              </h2>
              <small>
                {tracks.length} fontes · {record?.readings.length} leituras ·{" "}
                {record?.alerts.length} alertas
              </small>
            </div>
            <select
              aria-label="Métrica do replay"
              value={metric}
              onChange={(e) => setMetric(e.target.value as Metric)}
            >
              {Object.entries(metrics).map(([k, v]) => (
                <option value={k} key={k}>
                  {v}
                </option>
              ))}
            </select>
          </div>
          <div className="tracks">
            {tracks.map(({ id, rows, all, path }, i) => {
              const packet = latest(all, cursor),
                point = latest(rows, cursor),
                offline = packet && cursor - packet.timestamp >= timeout;
              const recent = point && cursor - point.timestamp < timeout;
              const active = record?.alerts.some(
                (a) =>
                  a.device_id === id &&
                  a.opened_at <= cursor &&
                  (!a.resolved_at || a.resolved_at > cursor),
              );
              const color = colors[i % colors.length];
              return (
                <div className="track" key={id}>
                  <div className="min-w-0">
                    <h3 className="truncate">{names.get(id) || id}</h3>
                    <small style={{ color: active ? "var(--red)" : undefined }}>
                      {offline
                        ? "Sem sinal"
                        : packet && !recent
                          ? "Sem leitura"
                          : active
                            ? "Em alerta"
                            : packet
                              ? "Com sinal"
                              : "Aguardando"}
                    </small>
                  </div>
                  <div
                    className="trace"
                    style={{ color }}
                    onClick={(e) => {
                      const box = e.currentTarget.getBoundingClientRect();
                      at(
                        from +
                          ((to - from) * (e.clientX - box.left)) / box.width,
                      );
                    }}
                  >
                    <svg
                      preserveAspectRatio="none"
                      viewBox="0 0 1000 80"
                      aria-hidden="true"
                    >
                      <path
                        d={path}
                        vectorEffect="non-scaling-stroke"
                        opacity=".22"
                      />
                      <path
                        d={path}
                        vectorEffect="non-scaling-stroke"
                        style={{
                          clipPath: "inset(0 " + (100 - percent) + "% 0 0)",
                        }}
                      />
                    </svg>
                    <i style={{ left: percent + "%" }} />
                  </div>
                  <div className="readout" style={{ color }}>
                    {recent ? format(point[metric]) : "—"}
                    <small>{units[metric]}</small>
                  </div>
                </div>
              );
            })}
          </div>
          <div className="transport">
            <button
              className="btn primary"
              onClick={() => {
                if (cursor >= to) setCursor(from);
                setPlay(!playing);
              }}
            >
              {playing ? <Pause /> : <Play />}
              {playing ? "Pausar" : "Reproduzir"}
            </button>
            <input
              aria-label="Posição do replay"
              type="range"
              min={from}
              max={to}
              step=".01"
              value={cursor}
              onChange={(e) => at(+e.target.value)}
            />
            <select
              aria-label="Velocidade"
              value={speed}
              onChange={(e) => setSpeed(+e.target.value)}
            >
              {[0.5, 1, 2, 5, 10, 30, 60].map((n) => (
                <option key={n} value={n}>
                  {n}×
                </option>
              ))}
            </select>
          </div>
          <div className="between">
            <small>{stamp(from)}</small>
            <small>{stamp(to)}</small>
          </div>
          {!!record?.alerts.length && (
            <>
              <h3 className="flex gap-2 mt-3">
                <Timer />
                Ir para um evento
              </h3>
              <div className="moments">
                {record.alerts.map((a) => (
                  <button
                    key={a.id}
                    className="btn"
                    onClick={() => at(a.opened_at)}
                  >
                    <Radio />
                    {clock(a.opened_at)} ·{" "}
                    {names.get(a.device_id) || a.device_id} · {alertTitle(a)}
                    <ChevronRight />
                  </button>
                ))}
              </div>
            </>
          )}
        </>
      )}
    </section>
  );
}
