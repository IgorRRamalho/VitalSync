import { useEffect, useRef, useState } from "react";
import {
  Activity,
  ArrowUpRight,
  Check,
  ChevronDown,
  ChevronUp,
  Radio,
  Ticket,
  Watch,
  Zap,
  RadioTower,
} from "lucide-react";
import {
  type Device,
  type Snapshot,
  format,
  label,
  protocols,
  request,
} from "./data";

const cases = [
  {
    id: "pulseiras",
    title: "Uma só API.",
    first: "Várias pulseiras.",
    tab: "Pulseiras",
    icon: Watch,
    channel: "Bluetooth LE",
    art: "pulse",
    copy: "Pulso, passos e bateria de várias marcas em tempo real.",
  },
  {
    id: "academia",
    title: "da turma.",
    first: "Ritmo",
    tab: "Academia",
    icon: Activity,
    channel: "WebSocket",
    art: "pulse",
    copy: "O treinador acompanha o pulso de cada aluno em tempo real.",
  },
  {
    id: "beneficios",
    title: "desconto.",
    first: "Passos viram",
    tab: "Benefícios",
    icon: Ticket,
    channel: "API REST",
    art: "steps",
    copy: "A loja libera um cupom de exemplo quando o cliente atinge 10 mil passos.",
  },
  {
    id: "campo",
    title: "em campo.",
    first: "Equipe",
    tab: "Campo",
    icon: RadioTower,
    channel: "Webhook",
    art: "field",
    copy: "Simule a abertura de um chamado quando a pulseira perder o sinal.",
  },
];
// The sprite has 15 camera poses from one Metal render. Only the active sheet loads.
function Wearable({ art }: { art: string }) {
  const [pose, setPose] = useState(7);
  const target = useRef(7);
  const frame = useRef(0);
  const angle = useRef(7);
  function turn(next: number) {
    target.current = Math.min(14, Math.max(0, next));
    cancelAnimationFrame(frame.current);
    function step() {
      const d = target.current - angle.current;
      angle.current += Math.sign(d);
      setPose(angle.current);
      if (Math.abs(d) > 1) frame.current = requestAnimationFrame(step);
    }
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      angle.current = target.current;
      setPose(target.current);
    } else step();
  }
  useEffect(() => () => cancelAnimationFrame(frame.current), []);
  return (
    <div className="model-orbit">
      <div
        role="slider"
        aria-label="Girar pulseira"
        aria-valuenow={pose}
        aria-valuemin={0}
        aria-valuemax={14}
        aria-valuetext={Math.round(((pose - 7) * 25) / 7) + " graus"}
        tabIndex={0}
        onKeyDown={(e) => {
          const value = (
            {
              ArrowLeft: pose - 1,
              ArrowDown: pose - 1,
              ArrowRight: pose + 1,
              ArrowUp: pose + 1,
              Home: 0,
              End: 14,
            } as Record<string, number>
          )[e.key];
          if (value != null) {
            e.preventDefault();
            turn(value);
          }
        }}
        onPointerMove={(e) => {
          if (
            e.pointerType === "mouse" &&
            window.matchMedia("(prefers-reduced-motion: reduce)").matches &&
            !e.buttons
          )
            return;
          const box = e.currentTarget.getBoundingClientRect();
          turn(
            Math.round(
              (((e.clientX - box.left) / box.width - 0.12) * 14) / 0.76,
            ),
          );
        }}
        onPointerLeave={(e) => {
          if (e.pointerType === "mouse") turn(7);
        }}
        onDoubleClick={() => turn(7)}
        className="case-model"
        style={{
          backgroundImage:
            "url(" +
            (process.env.NEXT_PUBLIC_BASE_PATH || "") +
            "/scenes/" +
            art +
            ".webp)",
          backgroundPosition:
            (pose % 5) * 25 + "% " + Math.floor(pose / 5) * 50 + "%",
        }}
      />
    </div>
  );
}

function Backdrop({ mode }: { mode: number }) {
  return (
    <svg
      className="case-back"
      viewBox="0 0 1200 360"
      preserveAspectRatio="xMidYMid slice"
      fill="none"
      aria-hidden="true"
    >
      {mode === 0 && (
        <>
          {Array.from({ length: 19 }, (_, i) => (
            <ellipse
              key={i}
              cx="586"
              cy="176"
              rx={184 + i * 7}
              ry={110 + i * 6}
              transform={`rotate(${-58 + i * 2} 586 176)`}
              stroke="#69e7ff"
              strokeOpacity={0.07 + i * 0.006}
            />
          ))}
          <path
            id="run-beat"
            d="M0 214 H299 Q325 214 334 189 T362 201 L382 215 L397 206 L411 230 L433 97 L449 269 L465 214 H615 Q655 214 665 190 T692 202 L718 214 L729 200 L744 236 L767 86 L787 273 L805 214 H1200"
          />
          <use
            href="#run-beat"
            stroke="#36deff"
            strokeWidth="2"
            opacity=".38"
          />
          <use
            href="#run-beat"
            stroke="#86ffff"
            className="live-streak"
            strokeWidth="3"
          />
        </>
      )}
      {mode === 1 && (
        <g className="race-lines">
          <path
            d="M-40 635 C 345 755 390 2 792 198 S 1108 340 1310 -190"
            stroke="#ff5419"
            strokeWidth="160"
          />
          {Array.from({ length: 5 }, (_, i) => (
            <path
              key={i}
              d={`M-40 ${551 + i * 40} C 345 ${671 + i * 40} 390 ${-97 + i * 48} 792 ${119 + i * 40} S ${1034 + i * 35} 340 ${1230 + i * 40} -190`}
              stroke="#ffedc9"
              strokeWidth="2.4"
            />
          ))}
          <path
            d="M-40 635 C 345 755 390 2 792 198 S 1108 340 1310 -190"
            stroke="#fff8e9"
            strokeDasharray="32 64"
            strokeWidth="4"
            className="lane"
          />
        </g>
      )}
      {mode === 2 && (
        <g transform="translate(586 207) rotate(-13)">
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <ellipse
              key={i}
              rx={200 + 30 * i}
              ry={54 + 24 * i}
              stroke="#ccb2ff"
              strokeOpacity={0.54 - 0.08 * i}
              strokeWidth={i === 0 ? 2 : 1}
            />
          ))}
          <ellipse
            rx="200"
            ry="54"
            stroke="#dfff66"
            strokeWidth="4"
            className="live-streak"
          />
          {Array.from({ length: 22 }, (_, i) => (
            <path
              key={i}
              d={`M${-205 + i * 19} -300 v${90 + ((i * 19) % 120)}`}
              stroke="#e1d5ff"
              strokeOpacity=".20"
            />
          ))}
        </g>
      )}
    </svg>
  );
}
function Trace({ device }: { device: Device }) {
  const pts = device.trend.slice(-32);
  const base = pts[0] ?? 0;
  const lo = Math.min(...pts, base - 7),
    hi = Math.max(...pts, base + 7);
  return (
    <svg viewBox="0 0 126 38" preserveAspectRatio="none" aria-hidden="true">
      <polyline
        points={pts
          .map(
            (n, i) =>
              (i * 125) / Math.max(1, pts.length - 1) +
              "," +
              (34 - (30 * (n - lo)) / (hi - lo)),
          )
          .join(" ")}
        stroke="currentColor"
        strokeWidth="2"
        fill="none"
        strokeLinejoin="round"
        strokeLinecap="round"
      />
    </svg>
  );
}

function Team({
  people,
  inspect,
}: {
  people: Device[];
  inspect: (id: string) => void;
}) {
  return (
    <div className="team">
      <div className="scene-top">
        Painel do treinador <Radio />
      </div>
      {people.map((d) => (
        <button
          className={d.hr_bpm === 178 ? "surge" : undefined}
          key={d.device_id}
          onClick={() => inspect(d.device_id)}
        >
          <span>
            {label(d)}
            <small>{protocols[d.protocol]}</small>
          </span>
          <Trace device={d} />
          <b>
            {format(d.hr_bpm)} <small>bpm</small>
          </b>
        </button>
      ))}
      {!people.length && <p>Sem leituras recentes.</p>}
    </div>
  );
}

function Feed({
  data,
  inspect,
}: {
  data: Snapshot;
  inspect: (id: string) => void;
}) {
  const source = data.devices.filter((d) =>
    ["gatt", "id115", "mi-band"].includes(d.protocol),
  );
  return (
    <div className="team source-feed">
      <div className="scene-top">
        /api/v1/ws <span>Ao vivo</span>
      </div>
      {source.map((d) => {
        const metric =
          d.protocol === "gatt"
            ? "hr_bpm"
            : d.protocol === "id115"
              ? "steps"
              : "battery";
        const active = data.now - d.times[metric] < data.rules.silence_seconds;
        return (
          <button key={d.device_id} onClick={() => inspect(d.device_id)}>
            <span>
              {protocols[d.protocol]}
              <small>
                {
                  { hr_bpm: "Frequência", steps: "Passos", battery: "Bateria" }[
                    metric
                  ]
                }
              </small>
            </span>
            {metric === "hr_bpm" ? (
              <Trace device={d} />
            ) : metric === "steps" ? (
              <div className="strides" aria-hidden="true">
                {[3, 6, 7, 4, 3, 5, 8, 6, 4, 3, 6, 4, 5, 4].map((n, i) => (
                  <i key={i} style={{ height: n * 11 + "%" }} />
                ))}
              </div>
            ) : (
              <div className="pack" aria-hidden="true">
                <i style={{ width: active ? d.battery + "%" : "0%" }} />
              </div>
            )}
            <b>
              {active ? format(d[metric]) : "—"}
              <small>
                {active
                  ? metric === "hr_bpm"
                    ? " bpm"
                    : metric === "battery"
                      ? "%"
                      : ""
                  : ""}
              </small>
            </b>
          </button>
        );
      })}
      {!source.length && <p>Sem dispositivos.</p>}
    </div>
  );
}
function Benefit({
  device,
  list,
  choose,
}: {
  device?: Device;
  list: Device[];
  choose: (id: string) => void;
}) {
  const amount = device?.steps ?? 0;
  return (
    <div className="benefit">
      <div className="tally">
        <div className="scene-top">
          Passos
          <select
            aria-label="Fonte de passos"
            value={device?.device_id ?? ""}
            onChange={(e) => choose(e.target.value)}
          >
            {list.map((d) => (
              <option value={d.device_id} key={d.device_id}>
                {protocols[d.protocol]}
              </option>
            ))}
          </select>
        </div>
        <div className="total">
          {device ? format(amount) : "—"} <small>de 10.000</small>
        </div>
        <div className="goal">
          <i style={{ width: Math.min(100, amount / 100) + "%" }} />
        </div>
      </div>
      {amount >= 10000 && (
        <div className="voucher" role="status">
          <Ticket />
          <b>10% de desconto</b>
          <span>Cupom liberado</span>
        </div>
      )}
    </div>
  );
}
function Dispatch({ data, device }: { data: Snapshot; device?: Device }) {
  if (!device) return <div className="team">Pulseira 04 indisponível.</div>;
  const seconds = Math.max(0, data.now - device.timestamp);
  const wait = data.rules.silence_seconds;
  const offline = data.loss === "offline";
  const event = data.alerts.find(
    (a) => a.kind === "silence" && a.device_id === device.device_id,
  );
  return (
    <div className="dispatch">
      <div className="team">
        <div className="scene-top">
          {device.group ?? "Dispositivo"} <span>{label(device)}</span>
        </div>
        <div className={"trace " + (offline ? "interrupted" : "")}>
          <Trace device={device} />
        </div>
        <div className="reception">
          {offline ? seconds + " s sem sinal" : "Sinal ativo"}
          <span>Limite de {wait} s</span>
        </div>
      </div>
      <div className="receipt" role="status">
        {event ? (
          <>
            <Check /> Chamado aberto <b>#{event.id}</b>
          </>
        ) : offline ? (
          "Aguardando sinal…"
        ) : (
          "Central conectada"
        )}
      </div>
    </div>
  );
}
function fromHash() {
  const id = window.location.hash.slice(1);
  return id === "painel"
    ? -1
    : Math.max(
        0,
        cases.findIndex((item) => item.id === id),
      );
}
export function Showcase({
  data,
  inspect,
}: {
  data: Snapshot;
  inspect: (id: string) => void;
}) {
  const [current, select] = useState(fromHash);
  const [client, choose] = useState("sensor-04");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const sync = () => select(fromHash());
    window.addEventListener("hashchange", sync);
    return () => window.removeEventListener("hashchange", sync);
  }, []);
  function open(i: number) {
    window.history.replaceState(
      window.history.state,
      "",
      "#" + (cases[i]?.id ?? "painel"),
    );
    select(i);
  }
  const info = cases[current];
  const connected = (d: Device, key: "steps" | "hr_bpm" | "battery") =>
    d[key] != null &&
    data.now - d.times[key] < data.rules.silence_seconds &&
    (d.protocol !== "mi-band" ||
      data.loss === "live" ||
      (key === "battery" && data.loss === "stale"));
  const team = data.devices.filter(
    (d) =>
      connected(d, "hr_bpm") &&
      ["gatt", "id115", "mi-band"].includes(d.protocol),
  );
  const sample = data.devices.find((d) => d.protocol === "mi-band");
  const peak = sample?.hr_bpm === 178;
  const list = data.devices.filter(
    (d) =>
      connected(d, "steps") &&
      ["mi-band", "hplus", "id115"].includes(d.protocol),
  );
  const device = list.find((d) => d.device_id === client) ?? list[0];
  const ready = (device?.steps ?? 0) >= 10000;
  const offline = data.loss === "offline";
  const off = [false, !sample, !device, !sample][current];
  const cta = [
    "Ver leituras",
    peak ? "Encerrar sprint" : "Simular sprint",
    ready ? "Ver leitura da meta" : "Completar 10 mil passos",
    offline ? "Restaurar sinal" : "Simular perda de sinal",
  ][current];
  async function act() {
    setBusy(true);
    try {
      if (current === 0)
        document.querySelector(".heading")?.scrollIntoView({
          behavior: window.matchMedia("(prefers-reduced-motion: reduce)")
            .matches
            ? "instant"
            : "smooth",
        });
      if (current === 1) await request("/preview/peak", "POST");
      if (current === 2 && device) {
        if (ready) inspect(device.device_id);
        else await request("/preview/goal", "POST", device.device_id);
      }
      if (current === 3)
        await request("/preview/loss", "POST", offline ? "live" : "offline");
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="showcase" aria-label="Casos de uso">
      <div className="case-picker">
        <div role="group" aria-label="Escolha um caso de uso">
          {cases.map(({ icon: Icon, tab }, i) => (
            <button
              key={tab}
              aria-pressed={current === i}
              onClick={() => open(i)}
            >
              <Icon />
              {tab}
            </button>
          ))}
        </div>
        <button
          aria-label={info ? "Ocultar casos de uso" : "Mostrar casos de uso"}
          aria-expanded={!!info}
          onClick={() => open(info ? -1 : 0)}
        >
          <span>{info ? "Ocultar exemplos" : "Explorar exemplos"}</span>
          {info ? <ChevronUp /> : <ChevronDown />}
        </button>
      </div>
      {info && (
        <div className={"case-stage scene-" + info.art} key={info.id}>
          <Backdrop mode={Math.max(0, current - 1)} />
          <div className="case-intro">
            <div className="case-channel">
              <i />
              {info.channel}
            </div>
            <h2>
              {info.first}
              <br />
              <span>{info.title}</span>
            </h2>
            <p>{info.copy}</p>
          </div>
          <button className="case-cta" onClick={act} disabled={busy || off}>
            {current === 3 ? (
              <Radio />
            ) : current === 2 ? (
              <Ticket />
            ) : current === 1 ? (
              <Zap />
            ) : (
              <ArrowUpRight />
            )}
            {cta}
          </button>
          <Wearable art={info.art} />
          <div className="case-result">
            {current === 0 ? (
              <Feed data={data} inspect={inspect} />
            ) : current === 1 ? (
              <Team people={team} inspect={inspect} />
            ) : current === 2 ? (
              <Benefit device={device} list={list} choose={choose} />
            ) : (
              <Dispatch data={data} device={sample} />
            )}
          </div>
        </div>
      )}
    </section>
  );
}
