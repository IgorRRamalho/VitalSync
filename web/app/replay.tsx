import { useEffect, useMemo, useRef, useState } from "react";
import {
  Play,
  Pause,
  RotateCcw,
  Radio,
  Activity,
  Timer,
  ChevronRight,
  Maximize2,
  Minimize2,
  SlidersHorizontal,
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
    fill = "",
    tail = "",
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
    const first = t - last >= quiet;
    const xy = x.toFixed(2) + " " + y.toFixed(2);
    d += (first ? "M" : "L") + xy + "h.2";
    fill += (first ? tail + "M" + x.toFixed(2) + " 80" : "") + "L" + xy;
    tail = "L" + x.toFixed(2) + " 80Z";
    last = t;
  }
  return { line: d, fill: fill + tail, low, high };
}
// A run ends at an observed recovery or a gap. Never interpolate missing readings.
function runsAbove(rows: Reading[], limit: number, quiet: number) {
  const runs: { start: number; end: number; peak: number }[] = [];
  let previous: Reading | undefined;
  for (const r of rows) {
    if (r.hr_bpm == null || r.hr_bpm <= limit) {
      previous = undefined;
      continue;
    }
    if (!previous || r.timestamp - previous.timestamp >= quiet) {
      runs.push({ start: r.timestamp, end: r.timestamp, peak: r.hr_bpm });
    } else {
      const run = runs[runs.length - 1];
      run.end = r.timestamp;
      run.peak = Math.max(run.peak, r.hr_bpm);
    }
    previous = r;
  }
  return runs;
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
  const [focus, setFocus] = useState("");
  const [query, setQuery] = useState(false);
  const rail = useRef<HTMLDivElement>(null);
  const jump = useRef(0);
  useEffect(() => () => cancelAnimationFrame(jump.current), []);
  function selectTrack(id: string) {
    setFocus(id);
    if (id)
      requestAnimationFrame(() => {
        const box = rail.current?.getBoundingClientRect();
        if (box && (box.top < 0 || box.bottom > innerHeight))
          rail.current?.scrollIntoView({
            block: "center",
            behavior: matchMedia("(prefers-reduced-motion: reduce)").matches
              ? "instant"
              : "smooth",
          });
      });
  }
  const timeout = data.rules.silence_seconds;
  function load() {
    setPlay(false);
    cancelAnimationFrame(jump.current);
    setFocus("");
    setTesting(false);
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
      setQuery(false);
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
  const [limit, setLimit] = useState(data.rules.hr_limit);
  const [testing, setTesting] = useState(false);
  const selectedTrack = tracks.find((item) => item.id === focus);
  const compare =
    testing && metric === "hr_bpm" && !!selectedTrack?.rows.length;
  const runs = useMemo(
    () =>
      compare && selectedTrack
        ? runsAbove(selectedTrack.rows, limit, timeout)
        : [],
    [compare, selectedTrack, limit, timeout],
  );
  const nextRun = runs.find((r) => r.start > cursor + 0.001) ?? runs[0];
  const position = (time: number) => ((time - from) / (to - from)) * 100;
  const percent = ((cursor - from) / (to - from)) * 100;
  const at = (t: number) => {
    setPlay(false);
    cancelAnimationFrame(jump.current);
    setCursor(Math.max(from, Math.min(t, to)));
  };
  function seek(t: number, id: string) {
    selectTrack(tracks.some((row) => row.id === id) ? id : "");
    const target = Math.max(from, Math.min(to, t));
    at(cursor);
    if (
      matchMedia("(prefers-reduced-motion: reduce)").matches ||
      Math.abs(target - cursor) < 0.1
    ) {
      setCursor(target);
      return;
    }
    const start = performance.now();
    function frame(time: number) {
      const k = Math.min(1, Math.max(0, (time - start) / 450));
      setCursor(
        k === 1 ? target : cursor + (target - cursor) * k * k * (3 - 2 * k),
      );
      if (k < 1) jump.current = requestAnimationFrame(frame);
    }
    jump.current = requestAnimationFrame(frame);
  }
  const names = new Map(data.devices.map((d) => [d.device_id, label(d)]));
  return (
    <section className="panel sheet session">
      <div className="between flex-wrap gap-2">
        <h2>
          <Activity /> {record ? clock(cursor) : "Sessão"}
        </h2>
        <div className="session-tools">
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
          <button
            type="button"
            className="btn"
            aria-expanded={query}
            onClick={() => setQuery(!query)}
          >
            <SlidersHorizontal />
            Filtros
          </button>
        </div>
      </div>
      {query && (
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
            <select
              value={minutes}
              onChange={(e) => setMinutes(+e.target.value)}
            >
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
      )}
      {error && <p role="alert">{error}</p>}
      {busy ? (
        <p>Carregando sessão…</p>
      ) : !tracks.length ? (
        <p>
          Sem amostras neste intervalo. Escolha outro período ou dispositivo.
        </p>
      ) : (
        <>
          <div className="session-meta">
            <small>
              {tracks.length} {tracks.length === 1 ? "fonte" : "fontes"} ·{" "}
              {record?.readings.length} leituras · {record?.alerts.length}{" "}
              alertas
            </small>
            <small>
              {focus
                ? "Clique no nome para voltar às fontes."
                : "Clique em uma fonte para ampliar a curva."}
            </small>
          </div>
          <div ref={rail} className={"tracks " + (focus ? "isolated" : "")}>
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
              const selected = focus === id;
              const name = names.get(id) || id;
              const state = offline
                ? "Sem sinal"
                : packet && !recent
                  ? "Sem leitura recente"
                  : active
                    ? "Em alerta"
                    : packet
                      ? "Com sinal"
                      : "Aguardando";
              return (
                <div
                  key={id}
                  className={"track " + (selected ? "focused" : "")}
                  hidden={!!focus && !selected}
                  style={{ "--trace": color } as React.CSSProperties}
                >
                  <button
                    type="button"
                    className="source-name"
                    aria-label={
                      selected ? "Ver todas as fontes" : "Ampliar " + name
                    }
                    aria-expanded={selected}
                    onClick={() => selectTrack(selected ? "" : id)}
                  >
                    <span className="min-w-0">
                      <b className="truncate">{name}</b>
                      <small
                        style={{
                          color:
                            offline || (packet && !recent)
                              ? "var(--quiet)"
                              : active
                                ? "var(--red)"
                                : undefined,
                        }}
                      >
                        {state}
                      </small>
                    </span>
                    {selected ? <Minimize2 /> : <Maximize2 />}
                  </button>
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
                      <defs>
                        <linearGradient id={"curve" + i} x2="0" y2="1">
                          <stop stopColor="currentColor" stopOpacity=".34" />
                          <stop
                            offset="1"
                            stopColor="currentColor"
                            stopOpacity="0"
                          />
                        </linearGradient>
                      </defs>
                      <path
                        d={path.line}
                        vectorEffect="non-scaling-stroke"
                        opacity=".26"
                      />
                      <g
                        style={{
                          clipPath: "inset(0 " + (100 - percent) + "% 0 0)",
                        }}
                      >
                        <path
                          fill={"url(#curve" + i + ")"}
                          stroke="none"
                          d={path.fill}
                        />
                        <path d={path.line} vectorEffect="non-scaling-stroke" />
                      </g>
                    </svg>
                    {selected && compare && (
                      <>
                        {limit >= path.low && limit <= path.high && (
                          <div
                            className="sim-line"
                            aria-hidden="true"
                            style={{
                              top:
                                ((68 -
                                  ((limit - path.low) /
                                    (path.high - path.low)) *
                                    58) /
                                  80) *
                                  100 +
                                "%",
                            }}
                          />
                        )}
                        <svg
                          viewBox="0 0 1000 80"
                          preserveAspectRatio="none"
                          className="sim-bands"
                          aria-hidden="true"
                        >
                          <path
                            stroke="none"
                            fill="currentColor"
                            d={runs
                              .map(
                                (r) =>
                                  "M" +
                                  position(r.start) * 10 +
                                  " 0h" +
                                  Math.max(
                                    2,
                                    (position(r.end) - position(r.start)) * 10,
                                  ) +
                                  "v80H" +
                                  position(r.start) * 10 +
                                  "Z",
                              )
                              .join("")}
                          />
                        </svg>
                      </>
                    )}
                    <i style={{ left: percent + "%" }} />
                  </div>
                  <div
                    className="readout"
                    style={{
                      color: !recent
                        ? "var(--faint)"
                        : active
                          ? "var(--red)"
                          : color,
                    }}
                  >
                    {recent ? format(point[metric]) : "—"}{" "}
                    <small>{units[metric]}</small>
                  </div>
                  {selected && (
                    <div className="track-footer">
                      <span>
                        {point
                          ? "Última leitura às " + clock(point.timestamp)
                          : "Sem leitura até aqui"}
                      </span>
                      {metric === "hr_bpm" && rows.length > 0 && (
                        <button
                          className="try-limit"
                          aria-expanded={testing}
                          onClick={() => setTesting(!testing)}
                        >
                          <SlidersHorizontal /> Testar limite
                        </button>
                      )}
                      <strong
                        style={{ color: active ? "var(--red)" : "var(--sub)" }}
                      >
                        {active ? "Alerta aberto" : "Sem alertas abertos"}
                      </strong>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
          {compare && (
            <section className="simulation">
              <label>
                Acima de {limit} bpm
                <input
                  aria-label="Limite simulado em bpm"
                  type="range"
                  min="1"
                  max="300"
                  value={limit}
                  onChange={(e) => setLimit(+e.target.value)}
                />
              </label>
              <div>
                <b>
                  {runs.length} {runs.length === 1 ? "trecho" : "trechos"} acima
                  do limite
                </b>
                <small>
                  Teste nesta curva. As lacunas separam os trechos. Nenhuma
                  regra ou alerta é alterado.
                </small>
              </div>
              <button
                className="btn"
                disabled={!nextRun}
                onClick={() => seek(nextRun.start, focus)}
              >
                {nextRun
                  ? "Ir para " +
                    clock(nextRun.start) +
                    " · pico de " +
                    nextRun.peak +
                    " bpm"
                  : "Sem picos"}
                <ChevronRight />
              </button>
            </section>
          )}
          <div className="transport">
            <button
              className="btn primary"
              onClick={() => {
                cancelAnimationFrame(jump.current);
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
                    aria-pressed={Math.abs(cursor - a.opened_at) < 0.005}
                    onClick={() => seek(a.opened_at, a.device_id)}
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
