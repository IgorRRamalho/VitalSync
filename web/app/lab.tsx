import { useEffect, useState } from "react";
import {
  Cpu,
  Binary,
  ArrowRight,
  Cable,
  RotateCcw,
  CheckCircle2,
} from "lucide-react";
import {
  type Snapshot,
  type Driver,
  type Metric,
  metrics,
  units,
  format,
  request,
  preview,
} from "./data";
import { useTask } from "./ui";

export function Lab({ data }: { data: Snapshot }) {
  const [catalog, setCatalog] = useState<Record<string, Driver>>({});
  const [protocol, setProtocol] = useState("gatt"),
    [hex, setHex] = useState("00 B2"),
    [characteristic, setChar] = useState("2a37");
  const [decoded, setResult] = useState<Partial<Record<Metric, number>>>({});
  const { busy, run, error } = useTask();
  useEffect(() => {
    run(async () => setCatalog(await request("/drivers")));
  }, []);
  const driver = catalog[protocol];
  const choose = (id: string) => {
    setProtocol(id);
    setHex(catalog[id].hex);
    setChar(catalog[id].characteristic);
    setResult({});
  };
  return (
    <div className="studio">
      <form
        className="panel sheet"
        onSubmit={(e) => {
          e.preventDefault();
          setResult({});
          run(async () =>
            setResult(
              await request("/decode", "POST", {
                device_id: "lab",
                protocol,
                hex: hex.trim(),
                characteristic: characteristic.trim(),
              }),
            ),
          );
        }}
      >
        <h2>
          <Binary />
          Decodificar pacote
        </h2>
        <div className="pair">
          <label>
            Protocolo
            <select value={protocol} onChange={(e) => choose(e.target.value)}>
              {Object.entries(catalog).map(([k, d]) => (
                <option key={k} value={k}>
                  {d.model}
                </option>
              ))}
            </select>
          </label>
          <label>
            Característica
            <input
              required
              maxLength={64}
              value={characteristic}
              onChange={(e) => {
                setChar(e.target.value);
                setResult({});
              }}
            />
          </label>
        </div>
        <label>
          Valor hexadecimal
          <textarea
            rows={3}
            required
            maxLength={1536}
            spellCheck={false}
            value={hex}
            onChange={(e) => {
              setHex(e.target.value);
              setResult({});
            }}
          />
        </label>
        <div className="byteview">
          {hex
            .replaceAll(" ", "")
            .match(/.{1,2}/g)
            ?.slice(0, 32)
            .map((v, i) => (
              <span key={i}>
                <small>{i.toString().padStart(2, "0")}</small>
                {v.toUpperCase()}
              </span>
            ))}
        </div>
        <div className="flex gap-2">
          <button
            type="button"
            className="btn"
            disabled={!driver}
            onClick={() => choose(protocol)}
          >
            <RotateCcw />
            Exemplo
          </button>
          <button className="btn primary flex-1" disabled={busy || !driver}>
            Decodificar
            <ArrowRight />
          </button>
        </div>
        {error && <p role="alert">{error}</p>}
        {!!Object.keys(decoded).length && (
          <div role="status" className="output">
            {Object.entries(decoded).map(([k, v]) => (
              <div key={k}>
                <small>{metrics[k as Metric]}</small>
                <div className="num">
                  {format(v)}
                  <small>{units[k as Metric]}</small>
                </div>
              </div>
            ))}
          </div>
        )}
        <small>
          Teste isolado. O pacote não entra no histórico e não dispara alertas.
          Use apenas bytes de exemplo sem identificadores.
        </small>
        {protocol === "id115" && (
          <p>
            O pacote IDO traz a última frequência conhecida. O sensor pode
            repetir o valor.
          </p>
        )}
      </form>
      <div className="stacked">
        <section className="panel sheet">
          <h2>
            <Cpu />
            Catálogo de drivers
          </h2>
          <p>
            Escolha um formato para carregar seu exemplo. As métricas
            disponíveis variam com o firmware e o pareamento.
          </p>
          {Object.entries(catalog).map(([id, d]) => (
            <button
              className={"driver lineitem " + (id === protocol ? "chosen" : "")}
              key={id}
              onClick={() => choose(id)}
            >
              <div>
                <h3>{d.model}</h3>
                <small>{d.firmware}</small>
                <p>{d.metrics.map((k) => metrics[k]).join(" · ")}</p>
              </div>
              {id === protocol ? <CheckCircle2 /> : <ArrowRight />}
            </button>
          ))}
        </section>
        <section className="panel sheet">
          <h2>
            <Cable />
            Integrações
          </h2>
          <p>
            {preview
              ? "O gateway, o broker MQTT e os webhooks rodam na instalação local."
              : "MQTT " +
                (data.mqtt ? "configurado" : "desativado") +
                " · Webhook " +
                (data.webhook ? "configurado" : "desativado")}
          </p>
          <a
            className="btn"
            href="https://github.com/IgorRRamalho/VitalSync/blob/main/docs/integration.md"
            target="_blank"
            rel="noreferrer"
          >
            Guia de integração <ArrowRight />
          </a>
        </section>
      </div>
    </div>
  );
}
