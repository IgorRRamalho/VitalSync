import { useState } from "react";
import { ArrowUpRight, ArrowRight, Cable } from "lucide-react";
import { Modal } from "./ui";
import { preview } from "./data";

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
    "Análise de sessões",
    "Compare treinos no seu aplicativo",
    "Consulte um período com início e fim para reconstruir a sessão e cruzar as leituras com os alertas.",
    "GET /api/v1/session",
  ],
  [
    "MQTT",
    "Automação",
    "Acione um fluxo no Node-RED",
    "Assine as medições com um cliente conectado ao seu broker. Por exemplo, use a bateria de cada pulseira para organizar a recarga.",
    "vitalsync/+/readings",
  ],
];
export function Destinations() {
  const [current, select] = useState(0);
  const [channel, scenario, title, body, example] = routes[current];
  return (
    <div>
      {" "}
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
        <code>{example}</code>
      </section>
    </div>
  );
}
export function IntegrationGuide() {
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
          <Destinations />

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
