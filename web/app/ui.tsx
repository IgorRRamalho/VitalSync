import { useId, useEffect, useRef, useState } from "react";
import {
  X,
  Heart,
  Footprints,
  Droplets,
  ChevronRight,
  Bluetooth,
  Smartphone,
  Radio,
  TriangleAlert,
} from "lucide-react";
import {
  age,
  format,
  label,
  protocols,
  alertTitle,
  alertState,
  type Alert,
  type Device,
} from "./data";

export function Brand() {
  return (
    <div className="brand">
      <img
        src={(process.env.NEXT_PUBLIC_BASE_PATH || "") + "/mark.svg"}
        width={34}
        height={34}
        alt=""
      />
      VitalSync
    </div>
  );
}
export function Modal({
  title,
  close,
  children,
}: {
  title: string;
  close: () => void;
  children: React.ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return (
    <dialog
      ref={ref}
      onCancel={close}
      onClick={(e) => {
        if (e.target === ref.current) close();
      }}
      aria-labelledby="dialog-title"
    >
      <section>
        <div className="between mb-5">
          <h2 id="dialog-title">{title}</h2>
          <button className="icon" aria-label="Fechar" onClick={close}>
            <X />
          </button>
        </div>
        {children}
      </section>
    </dialog>
  );
}
export function Spark({ values }: { values: number[] }) {
  const id = useId();
  if (values.length < 2)
    return (
      <span className="sample">
        {values.length === 1 ? "1 leitura" : "Sem dados"}
      </span>
    );
  const min = Math.min(...values),
    max = Math.max(...values),
    span = Math.max(12, max - min);
  const points = values.map((v, i) => [
    (i * 190) / (values.length - 1) + 3,
    32 - ((v - (min + max) / 2) * 48) / span,
  ]);
  let path = "M" + points[0].join(",");
  for (let i = 1; i < points.length; i++) {
    const [x, y] = points[i],
      [px, py] = points[i - 1];
    const k = (x - px) * 0.42;
    path +=
      " C" + (px + k) + " " + py + " " + (x - k) + " " + y + " " + x + " " + y;
  }
  return (
    <svg
      viewBox="0 0 201 66"
      preserveAspectRatio="none"
      className="spark"
      role="img"
      aria-label={
        "Últimas " +
        values.length +
        " leituras entre " +
        min +
        " e " +
        max +
        " bpm"
      }
    >
      <defs>
        <linearGradient id={id} x2="0" y2="1">
          <stop stopColor="currentColor" stopOpacity=".3" />
          <stop offset="1" stopColor="currentColor" stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={path + " L193 66 H3Z"} fill={"url(#" + id + ")"} />
      <path
        d={path}
        fill="none"
        stroke="currentColor"
        strokeWidth="2.4"
        vectorEffect="non-scaling-stroke"
        strokeLinecap="round"
      />
      <circle
        cx="193"
        cy={points.at(-1)![1]}
        r="7"
        fill="currentColor"
        opacity=".15"
      />
      <circle cx="193" cy={points.at(-1)![1]} r="3.3" fill="currentColor" />
    </svg>
  );
}
function Battery({ value, low }: { value?: number; low: boolean }) {
  return (
    <span className={"battery " + (low ? "low" : "")} title="Bateria">
      <svg
        width="22"
        height="13"
        viewBox="0 0 22 13"
        fill="none"
        aria-hidden="true"
      >
        <rect
          x="1"
          y="1.5"
          width="17"
          height="10"
          rx="2.3"
          stroke="currentColor"
          strokeWidth="1.3"
        />
        <path
          d="M20.5 5v3"
          stroke="currentColor"
          strokeWidth="1.4"
          strokeLinecap="round"
        />
        <rect
          x="3"
          y="3.5"
          width={(13 * (value || 0)) / 100}
          height="6"
          rx="1"
          fill={
            value == null ? "transparent" : low ? "var(--red)" : "var(--green)"
          }
        />
      </svg>
      {format(value)}
      {value != null ? "%" : ""}
    </span>
  );
}
export function Watch({ protocol }: { protocol: string }) {
  const id = useId();
  const colors: Record<string, string> = {
    gatt: "#b9d92c",
    hplus: "#1f887f",
    id115: "#319ab9",
    "mi-band": "#ff713c",
    "health-connect": "#4384ae",
    "apple-health": "#a15f57",
  };
  const tint = colors[protocol] ?? "#6559a5";
  const round = ["mi-band", "id115"].includes(protocol);
  const w = round ? 20 : 27;
  return (
    <svg width="42" height="48" viewBox="-21 -24 42 48" aria-hidden="true">
      <defs>
        <linearGradient id={id} x2=".95" y2=".35">
          <stop stopColor={tint} />
          <stop offset=".25" stopColor={tint} />
          <stop offset="1" stopColor="#121826" />
        </linearGradient>
      </defs>
      <g transform="rotate(14)">
        <rect
          x="-9"
          y="-23"
          width="18"
          height="46"
          rx="5"
          fill={"url(#" + id + ")"}
        />
        <rect
          x={w / 2 - 1}
          y="-6"
          width="3"
          height="8"
          rx="1.3"
          fill="#4c556c"
        />
        <rect
          x={-w / 2}
          y="-16"
          width={w}
          height="32"
          rx={round ? 10 : 8}
          fill="#151b2a"
          stroke={tint}
          strokeWidth="2"
        />
        <path
          d="M-7 0h3l2-5 3 10 2-6 1 1h3"
          stroke="#67f6ce"
          fill="none"
          strokeWidth="1.8"
          strokeLinejoin="round"
          strokeLinecap="round"
        />
        <rect x="-3" y="9" width="6" height="1.5" rx=".7" fill="#a1a6c1" />
      </g>
    </svg>
  );
}
export function Card({
  device: d,
  alerts,
  now,
  timeout,
  open,
}: {
  device: Device;
  alerts: Alert[];
  now: number;
  timeout: number;
  open: () => void;
}) {
  const a = alerts.find((a) => a.kind === "high_hr") || alerts[0];
  const offline = now - d.timestamp >= timeout;
  const mobile = [
    "health-connect",
    "apple-health",
    "rest",
    "open-wearables",
  ].includes(d.protocol);
  const stale = now - (d.times.hr_bpm ?? 0) >= timeout;
  const oxygen = now - d.times.spo2 < timeout ? d.spo2 : undefined;
  return (
    <button
      className={"device panel " + (offline ? "offline" : a ? "warning" : "")}
      onClick={open}
    >
      <div className="between">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="watch">
            <Watch protocol={d.protocol} />
            <span
              className="dot"
              aria-label={offline ? "Sem sinal" : "Ativo"}
            />
          </div>
          <div className="min-w-0">
            <h3 className="truncate">{label(d)}</h3>
            <span className="source">
              {mobile ? <Smartphone /> : <Bluetooth />}
              {protocols[d.protocol] || d.protocol}
              {d.group && <span className="truncate"> · {d.group}</span>}
            </span>
          </div>
        </div>
        <Battery
          value={d.battery}
          low={alerts.some((a) => a.kind === "battery")}
        />
      </div>
      <div className="between pulse">
        <div>
          <span className="measure">
            <Heart fill="currentColor" /> Frequência
          </span>
          <div className="value">
            {stale ? "—" : format(d.hr_bpm)} <small>bpm</small>
          </div>
        </div>
        <Spark values={stale ? [] : d.trend} />
      </div>
      <div className="between bottom">
        <span>
          <Droplets />
          {format(oxygen)}
          {oxygen != null ? "%" : ""} <small>SpO₂</small>
        </span>
        <span>
          <Footprints />
          {format(d.steps)} <small>passos</small>
        </span>
      </div>
      <div className="between sync">
        <span>
          {a ? (
            <>
              <TriangleAlert />
              {alertState(a) || alertTitle(a)}
            </>
          ) : (
            <>
              <Radio />
              {offline ? "Sem sinal · " : "Atualizado "}
              {age(d.timestamp, now)}
            </>
          )}
        </span>
        <ChevronRight />
      </div>
    </button>
  );
}
export function useTask() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function run(operation: () => Promise<void>) {
    setError("");
    setBusy(true);
    try {
      await operation();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Tente novamente.");
    } finally {
      setBusy(false);
    }
  }
  return { run, busy, error, clearError: () => setError("") };
}
