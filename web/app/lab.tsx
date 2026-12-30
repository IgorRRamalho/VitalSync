import { useEffect, useRef, useState } from "react";
import {
  Cpu,
  Binary,
  ArrowRight,
  Cable,
  RotateCcw,
  CheckCircle2,
  Check,
  Copy,
  Radio,
  Heart,
  Battery,
  Footprints,
  Droplets,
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
import { Destinations } from "./signals";
import { useTask } from "./ui";

type Output = Partial<Record<Metric, number>>;
const examples = ["00 B2", "00 4E"];
const icons = {
  hr_bpm: Heart,
  battery: Battery,
  steps: Footprints,
  spo2: Droplets,
};

function Measurement({
  values,
  bytes,
  heart,
}: {
  values: Output;
  bytes: string[];
  heart: boolean;
}) {
  const [selected, select] = useState<Metric>();
  const [copy, setCopy] = useState("");
  const keys = Object.keys(values) as Metric[];
  const key = selected || keys[0];
  const Icon = icons[key] || Radio;
  const number = values[key];
  const bits =
    heart &&
    bytes[0] === "00" &&
    bytes.length === 2 &&
    number === parseInt(bytes[1], 16)
      ? number.toString(2).padStart(8, "0").split("")
      : [];
  return (
    <>
      <div className="meter" key={key}>
        <svg viewBox="0 0 240 240" aria-hidden="true">
          <circle
            cx="120"
            cy="120"
            r="109"
            strokeDasharray="1 4.7"
            strokeWidth="8"
          />
          <circle
            cx="120"
            cy="120"
            r="99"
            strokeDasharray="420 220"
            strokeLinecap="round"
            strokeWidth="2.2"
          />
          <circle
            cx="120"
            cy="120"
            r="94"
            strokeDasharray="95 510"
            strokeLinecap="round"
            strokeWidth="2"
          />
        </svg>
        <Icon />
        <div role="status">
          <span>{metrics[key] || "Aguardando"}</span>
          <b
            style={
              number != null && number >= 1000
                ? { fontSize: format(number).length > 7 ? "1.8rem" : "2.6rem" }
                : undefined
            }
          >
            {format(number)}
          </b>
          <span>{units[key] || " "}</span>
        </div>
      </div>
      {keys.length > 1 && (
        <div className="measures">
          {keys.map((k) => (
            <button
              key={k}
              type="button"
              aria-pressed={key === k}
              onClick={() => select(k)}
            >
              {metrics[k]}{" "}
              <b>
                {format(values[k])}
                {units[k]}
              </b>
            </button>
          ))}
        </div>
      )}
      {!!bits.length && (
        <details className="bit-guide">
          <summary>
            <span className="bits" aria-hidden="true">
              {bits.map((b, i) => (
                <span
                  key={i}
                  style={{ animationDelay: i * 42 + "ms" }}
                  data-bit={b}
                >
                  {b}
                </span>
              ))}
            </span>
            <span>
              Como {bytes[1]} vira {number} bpm?
            </span>
          </summary>
          <p>
            O primeiro byte, 00, indica que a frequência cabe em um byte. O
            segundo, {bytes[1]}, é o valor em hexadecimal. Cada posição acesa
            soma uma potência de dois.
          </p>
          <strong>
            {bits
              .flatMap((b, i) => (b === "1" ? [2 ** (7 - i)] : []))
              .join(" + ") || "0"}{" "}
            = {number} bpm
          </strong>
        </details>
      )}
      {!!keys.length && (
        <button
          className="payload"
          type="button"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(JSON.stringify(values));
              setCopy("Copiado");
            } catch {
              setCopy("Selecione o texto para copiar");
            }
          }}
        >
          <code>{JSON.stringify(values)}</code>
          <span>
            {copy || "Copiar JSON"} {copy === "Copiado" ? <Check /> : <Copy />}
          </span>
        </button>
      )}
    </>
  );
}

export function Lab({ data }: { data: Snapshot }) {
  const entry = useRef<HTMLFormElement>(null);
  const output = useRef<HTMLElement>(null);
  function reveal(target: HTMLElement | null) {
    if (target && matchMedia("(max-width: 900px)").matches)
      target.scrollIntoView({
        block: "nearest",
        behavior: matchMedia("(prefers-reduced-motion: reduce)").matches
          ? "instant"
          : "smooth",
      });
  }
  const [catalog, setCatalog] = useState<Record<string, Driver>>({});
  const [protocol, setProtocol] = useState("gatt"),
    [hex, setHex] = useState("00 B2"),
    [characteristic, setChar] = useState("2a37");
  const [decoded, setResult] = useState<Output>();
  const [revision, refresh] = useState(0);
  const { busy, run, error, clearError } = useTask();
  const [loadingFailed, setLoadingFailed] = useState(false);
  const driver = catalog[protocol];
  const heart =
    protocol === "gatt" &&
    /^(?:0x)?(?:2a37|00002a37-0000-1000-8000-00805f9b34fb)$/i.test(
      characteristic.trim(),
    );
  const bytes =
    hex
      .replaceAll(" ", "")
      .toUpperCase()
      .match(/.{1,2}/g) || [];
  async function decode() {
    setResult(undefined);
    const values = await request<Output>("/decode", "POST", {
      device_id: "lab",
      protocol,
      hex: hex.trim(),
      characteristic: characteristic.trim(),
    });
    if (!Object.keys(values).length)
      throw Error("O pacote não contém uma medição disponível.");
    setResult(values);
    refresh((n) => n + 1);
  }
  useEffect(() => {
    run(async () => {
      const items = await request<Record<string, Driver>>("/drivers").catch(
        (e) => {
          setLoadingFailed(true);
          throw e;
        },
      );
      setCatalog(items);
      if (items.gatt) await decode();
    });
  }, []);
  function edit(value: string) {
    clearError();
    setHex(value);
    setResult(undefined);
  }
  function choose(id: string) {
    setProtocol(id);
    setChar(catalog[id].characteristic);
    edit(catalog[id].hex);
  }
  return (
    <div className="lab-grid">
      <form
        className="panel sheet packet"
        ref={entry}
        onSubmit={(e) => {
          e.preventDefault();
          if (!busy && driver)
            run(async () => {
              await decode();
              requestAnimationFrame(() => reveal(output.current));
            });
        }}
      >
        <h2>
          <Binary />
          Pacote da pulseira
        </h2>
        <div className="pair">
          <label>
            Protocolo
            <select
              value={protocol}
              disabled={busy}
              onChange={(e) => choose(e.target.value)}
            >
              {Object.entries(catalog).map(([id, d]) => (
                <option key={id} value={id}>
                  {d.model}
                </option>
              ))}
            </select>
          </label>
          <label>
            Característica
            <input
              required
              disabled={busy}
              maxLength={64}
              value={characteristic}
              onChange={(e) => {
                setChar(e.target.value);
                edit(hex);
              }}
            />
          </label>
        </div>
        <label>
          Valor hexadecimal
          <textarea
            rows={1}
            required
            disabled={busy}
            maxLength={1536}
            spellCheck={false}
            value={hex}
            onChange={(e) => edit(e.target.value)}
          />
        </label>
        {heart && (
          <div className="presets">
            <span>Experimente</span>
            {examples.map((v) => (
              <button
                key={v}
                type="button"
                disabled={busy}
                aria-pressed={bytes.join(" ") === v}
                onClick={() => edit(v)}
              >
                {v}
              </button>
            ))}
          </div>
        )}
        <div className={"byteview " + (bytes.length === 2 ? "two-bytes" : "")}>
          {bytes.slice(0, 32).map((v, i) => (
            <span key={i + "-" + v}>
              <small>
                {heart && bytes.length === 2 && bytes[0] === "00"
                  ? i === 0
                    ? "Formato"
                    : "Frequência"
                  : "Byte " + i}
              </small>
              <b>{v}</b>
            </span>
          ))}
          {bytes.length > 32 && <small>+ {bytes.length - 32} bytes</small>}
          {!bytes.length && (
            <small>Digite os bytes ou carregue um exemplo.</small>
          )}
        </div>
        {error && <p role="alert">{error}</p>}
        <div className="flex gap-2">
          <button
            type="button"
            className="btn"
            disabled={busy || !driver}
            onClick={() => choose(protocol)}
          >
            <RotateCcw />
            Exemplo
          </button>
          <button className="btn primary flex-1" disabled={busy || !driver}>
            Decodificar <ArrowRight />
          </button>
        </div>
        <small>
          Teste isolado com dados de exemplo. Nenhuma leitura é gravada e nenhum
          alerta é disparado.
        </small>
        {protocol === "id115" && (
          <p>
            O pacote IDO traz a última frequência conhecida. O sensor pode
            repetir o valor.
          </p>
        )}
      </form>
      <section
        className="panel sheet decoder"
        ref={output}
        data-ready={!!decoded}
        data-alt={bytes.join(" ") === "00 4E" && heart}
      >
        <div className="between">
          <h2>
            <Radio />
            Medição
          </h2>
          <small>{driver?.model}</small>
        </div>
        <Measurement
          key={decoded ? revision : "idle"}
          values={decoded || {}}
          bytes={bytes}
          heart={heart}
        />
        {!decoded && (
          <p>
            {loadingFailed
              ? "Não foi possível carregar o catálogo. Abra a aba novamente."
              : error
                ? "Confira o pacote e tente novamente."
                : busy
                  ? "Lendo os bytes…"
                  : "Clique em Decodificar para ler o novo pacote."}
          </p>
        )}
      </section>
      <section className="panel sheet lab-catalog">
        <h2>
          <Cpu />
          Catálogo de drivers
        </h2>
        <p>
          Escolha um formato para carregar um exemplo. As medições disponíveis
          variam com o firmware e o pareamento.
        </p>
        <div className="driver-list">
          {Object.entries(catalog).map(([id, d]) => (
            <button
              key={id}
              disabled={busy}
              aria-pressed={id === protocol}
              className={"driver lineitem " + (id === protocol ? "chosen" : "")}
              onClick={() => {
                choose(id);
                requestAnimationFrame(() => reveal(entry.current));
              }}
            >
              <div>
                <h3>{d.model}</h3>
                <small>{d.firmware}</small>
                <p>{d.metrics.map((k) => metrics[k]).join(" · ")}</p>
              </div>
              {id === protocol ? <CheckCircle2 /> : <ArrowRight />}
            </button>
          ))}
        </div>
      </section>
      <section className="panel sheet">
        <h2>
          <Cable />
          Integrações
        </h2>
        <p>
          {preview
            ? "Veja onde as leituras podem chegar com seu servidor. A demo funciona só nesta aba."
            : "MQTT " +
              (data.mqtt ? "configurado" : "desativado") +
              " · Webhook " +
              (data.webhook ? "configurado" : "desativado")}
        </p>
        <Destinations data={data} />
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
  );
}
