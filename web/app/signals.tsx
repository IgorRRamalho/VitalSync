import { useState } from "react";
import { ArrowUpRight, ArrowRight, Cable } from "lucide-react";
import { Modal } from "./ui";
import {
  type Snapshot,
  type Metric,
  label,
  protocols,
  format,
  units,
  preview,
  alertTitle,
} from "./data";

// Six paths meet at the same time. The waveform is decoration, never sensor data.
export function Signals() {
  return (
    <svg
      className="signals"
      aria-hidden="true"
      viewBox="0 0 540 120"
      preserveAspectRatio="none"
    >
      {[
        "var(--cyan)",
        "#ac87ff",
        "var(--lime)",
        "var(--coral)",
        "#ff9948",
        "#44dab5",
      ].map((color, i) => {
        const start = 7 + i * 21;
        const d =
          "M0 " +
          start +
          " C130 " +
          (start - 44) +
          ", 168 " +
          (136 - start) +
          ", 267 60 S 363 " +
          (start - 12) +
          ", 540 " +
          (120 - start);
        return (
          <g key={i} stroke={color}>
            <path
              d={d}
              strokeWidth="6"
              opacity=".16"
              style={{ filter: "blur(5px)" }}
            />
            <path d={d} opacity=".56" />
            <path
              className="packet-light"
              pathLength="100"
              strokeWidth="2.7"
              strokeDasharray="1.6 98.4"
              d={d}
              style={{ animationDelay: -i * 0.72 + "s" }}
            />
          </g>
        );
      })}
    </svg>
  );
}

const routes = [
  [
    "WebSocket",
    "Academia",
    "Atualize o painel do treinador",
    "Acompanhe o pulso de várias pessoas durante o treino. O painel recebe o estado dos dispositivos do grupo pelo mesmo canal.",
    "/api/v1/ws",
  ],
  [
    "Webhook",
    "Equipe em campo",
    "Avise a central de operações",
    "Combine bateria e frequência em uma regra. Quando o alerta abrir, o servidor envia um evento ao sistema da equipe.",
    "alert.opened",
  ],
  [
    "API REST",
    "Desafio de passos",
    "Monte um ranking entre marcas",
    "Compare os últimos contadores enviados. Para um desafio real, alinhe o período e o horário de reinício de cada aparelho.",
    "GET /api/v1/snapshot",
  ],
  [
    "MQTT",
    "Automação",
    "Receba leituras por dispositivo",
    "Assine os tópicos de leitura no seu sistema. Este exemplo filtra as mensagens com o campo battery abaixo de 70%.",
    "vitalsync/+/readings",
  ],
];
function RoutePreview({ data, channel }: { data: Snapshot; channel: string }) {
  if (channel === "Webhook") {
    return (
      <div className="route-sample">
        <small>Alertas abertos no painel</small>
        {!data.alerts.length ? (
          <p>
            {preview
              ? "Simule um pico de 178 bpm na visão geral para ver o alerta aqui."
              : "Nenhum alerta aberto."}
          </p>
        ) : (
          data.alerts.slice(0, 3).map((a) => {
            const device = data.devices.find(
              (d) => d.device_id === a.device_id,
            );
            return (
              <div key={a.id}>
                <span>{device ? label(device) : a.device_id}</span>
                <b>{alertTitle(a)}</b>
              </div>
            );
          })
        )}
      </div>
    );
  }
  const metric: Metric =
    channel === "WebSocket"
      ? "hr_bpm"
      : channel === "MQTT"
        ? "battery"
        : "steps";
  const list = data.devices.filter(
    (d) =>
      d[metric] != null &&
      data.now - d.times[metric] < data.rules.silence_seconds &&
      (metric !== "battery" || d.battery! < 70),
  );
  if (metric !== "hr_bpm")
    list.sort(
      (a, b) => (metric === "steps" ? -1 : 1) * (a[metric]! - b[metric]!),
    );
  return (
    <div className="route-sample">
      <small>
        {metric === "steps"
          ? "Top 3 · últimos contadores"
          : metric === "battery"
            ? "Bateria abaixo de 70% · até 3 fontes"
            : "Treino · até 3 fontes ao vivo"}
      </small>
      {list.length === 0 ? (
        <p>
          {metric === "battery"
            ? "Nenhuma leitura recente abaixo de 70%."
            : "Sem medições recentes para esta prévia."}
        </p>
      ) : (
        list.slice(0, 3).map((d, i) => (
          <div key={d.device_id}>
            <span>
              {metric === "steps" ? i + 1 + ". " : ""}
              {label(d)} <small>{protocols[d.protocol] || d.protocol}</small>
            </span>
            <b>
              {format(d[metric])}
              {units[metric]}
            </b>
          </div>
        ))
      )}
    </div>
  );
}
export function Destinations({ data }: { data: Snapshot }) {
  const [current, select] = useState(0);
  const [channel, scenario, title, body, example] = routes[current];
  return (
    <div>
      <div className="routes">
        {routes.map(([name], i) => (
          <button
            key={name}
            aria-pressed={current === i}
            onClick={() => select(i)}
          >
            {name}
          </button>
        ))}
      </div>
      <section className="route-detail" key={channel}>
        <strong>{scenario}</strong>
        <h3>{title}</h3>
        <p>{body}</p>
        <RoutePreview data={data} channel={channel} />
        <code>{example}</code>
      </section>
    </div>
  );
}
export function IntegrationGuide({ data }: { data: Snapshot }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button className="guide-link" onClick={() => setOpen(true)}>
        <Cable />
        Como integrar
        <ArrowUpRight />
      </button>
      {open && (
        <Modal title="Integrações" close={() => setOpen(false)}>
          <p>
            O VitalSync reúne leituras de fontes Bluetooth e dos apps de celular
            no seu servidor. Escolha como usá-las.
          </p>
          <Destinations data={data} />

          <p>
            {preview
              ? "Os exemplos são ilustrativos. Para conectar dispositivos e outros sistemas, rode o servidor."
              : "Os canais externos precisam ser configurados no servidor."}
          </p>
          <a
            className="btn primary mt-4"
            href="https://github.com/IgorRRamalho/VitalSync/blob/main/docs/integration.md"
            target="_blank"
            rel="noreferrer"
          >
            Abrir guia de integração <ArrowRight />
          </a>
        </Modal>
      )}
    </>
  );
}
