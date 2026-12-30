import { Heart, Droplet, Bell, ArrowUpRight } from "lucide-react";
import { format, type Snapshot } from "./data";

function Rings({ fractions }: { fractions: number[] }) {
  return (
    <svg viewBox="-60 -60 120 120" className="rings" aria-hidden="true">
      {fractions.map((f, i) => {
        const radius = 53 - i * 14;
        const color = ["var(--lime)", "var(--coral)", "var(--cyan)"][i];
        const angle = f * Math.PI * 2;
        return (
          <g key={i} transform="rotate(-90)">
            <circle
              r={radius}
              fill="none"
              stroke={color}
              opacity=".15"
              strokeWidth={12}
            />
            {f > 0 && (
              <>
                <circle
                  r={radius}
                  fill="none"
                  stroke={color}
                  pathLength="1"
                  strokeDasharray={f + " 1"}
                  strokeLinecap="round"
                  strokeWidth={12}
                />
                <circle
                  cx={radius * Math.cos(angle)}
                  cy={radius * Math.sin(angle)}
                  r={6}
                  fill={color}
                  style={{ filter: "drop-shadow(0 -2px 2px #0006)" }}
                />
              </>
            )}
          </g>
        );
      })}
    </svg>
  );
}
function Oxygen({ value }: { value?: number }) {
  return (
    <svg viewBox="0 0 120 66" className="o2" aria-hidden="true">
      {Array.from({ length: 26 }, (_, i) => {
        const a = Math.PI * (1 - i / 25);
        return (
          <g key={i}>
            {[37, 44, 51, 58].map((r) => (
              <circle
                key={r}
                r={2.02}
                cx={60 + r * Math.cos(a)}
                cy={62 - r * Math.sin(a)}
                fill="currentColor"
                opacity={
                  i < Math.round((value ?? 0) * 0.26)
                    ? (r - 37) / 33 + 0.35
                    : 0.13
                }
              />
            ))}
          </g>
        );
      })}
    </svg>
  );
}
export function Summary({
  data,
  now,
  alerts,
}: {
  data: Snapshot;
  now: number;
  alerts: () => void;
}) {
  const all = data.devices.length;
  const online = data.devices.filter(
    (d) => now - d.timestamp < data.rules.silence_seconds,
  );
  const pulse = online.filter(
    (d) => now - d.times.hr_bpm < data.rules.silence_seconds,
  );
  const oxygen = online.filter(
    (d) => now - d.times.spo2 < data.rules.silence_seconds,
  );
  const hr = pulse.length
    ? Math.round(pulse.reduce((sum, d) => sum + d.hr_bpm!, 0) / pulse.length)
    : undefined;
  const spo = oxygen.length
    ? Math.round(oxygen.reduce((sum, d) => sum + d.spo2!, 0) / oxygen.length)
    : undefined;
  const stats = [online.length, pulse.length, oxygen.length];
  const open = data.alerts.filter((a) => !a.acknowledged_at).length;
  return (
    <section className="overview">
      <div className="panel connections">
        <Rings fractions={stats.map((n) => n / (all || 1))} />
        <div className="legend">
          {["Ativos", "Pulso", "SpO₂"].map((s, i) => (
            <div className="between" key={s}>
              <span>
                <i />
                {s}
              </span>
              <b>
                {stats[i]}
                <small> / {all}</small>
              </b>
            </div>
          ))}
        </div>
      </div>
      <div className="panel summaryCell">
        <span className="summaryTitle">
          <Heart fill="currentColor" />
          Frequência média
        </span>
        <div className="between">
          <div className="num">
            {format(hr)}
            <small> bpm</small>
          </div>
          <svg
            className="bars"
            viewBox="0 0 108 64"
            role="img"
            aria-label="Faixa recente de batimentos por dispositivo"
          >
            {pulse.slice(0, 9).map((d, i) => {
              const last = d.trend.slice(-24);
              const y = (v: number) =>
                Math.max(5, Math.min(59, 60 - ((v - 40) * 54) / 145));
              const a = y(Math.max(...last)),
                b = y(Math.min(...last)),
                x = 108 - ((i + 0.5) * 108) / Math.min(9, pulse.length);
              return (
                <g key={d.device_id}>
                  <line
                    x1={x}
                    x2={x}
                    y1={a - 3}
                    y2={b + 3}
                    stroke="currentColor"
                    strokeWidth="8"
                    strokeLinecap="round"
                  />
                  <circle cx={x} cy={y(d.hr_bpm!)} r={2} fill="white" />
                </g>
              );
            })}
          </svg>
        </div>
      </div>
      <div className="panel summaryCell oxygen">
        <span className="summaryTitle">
          <Droplet fill="currentColor" />
          SpO₂ média
        </span>
        <div className="between">
          <div className="num">
            {format(spo)}
            <small> %</small>
          </div>
          <Oxygen value={spo} />
        </div>
      </div>
      <button className="panel summaryCell urgent" onClick={alerts}>
        <span className="summaryTitle">
          <Bell fill="currentColor" />
          Alertas ativos
          <ArrowUpRight className="ml-auto" />
        </span>
        <div className="between">
          <div className="num">{data.alerts.length}</div>
          <span className={"statusPill " + (open ? "unread" : "")}>
            {open
              ? open + (open === 1 ? " pendente" : " pendentes")
              : "Sem pendências"}
          </span>
        </div>
      </button>
    </section>
  );
}
