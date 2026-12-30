import { useEffect, useState, useRef } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Download,
  RefreshCw,
  Check,
} from "lucide-react";
import {
  type Alert,
  type Device,
  type Reading,
  type Page,
  request,
  stamp,
  label,
  protocols,
  format,
  describe,
  alertState,
} from "./data";
import { useTask } from "./ui";

function exportCSV(items: Reading[]) {
  const rows = items.map((r) =>
    [
      r.device_id,
      r.protocol,
      new Date(r.timestamp * 1000).toISOString(),
      r.hr_bpm,
      r.spo2,
      r.steps,
      r.battery,
    ].join(","),
  );
  const a = document.createElement("a");
  a.href = URL.createObjectURL(
    new Blob(
      [
        [
          "device_id,protocol,timestamp,hr_bpm,spo2,steps,battery",
          ...rows,
        ].join("\r\n"),
      ],
      { type: "text/csv" },
    ),
  );
  a.download = "vitalsync.csv";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
export function Ack({ alert, onDone }: { alert: Alert; onDone?: () => void }) {
  const { run, busy, error } = useTask();
  return alert.resolved_at ? (
    <span className="success">
      {alertState(alert)} {stamp(alert.resolved_at)}
    </span>
  ) : alert.acknowledged_at ? (
    <span className="success inline-flex items-center gap-1">
      <Check /> Reconhecido
    </span>
  ) : (
    <>
      <button
        className="btn small"
        disabled={busy}
        onClick={() =>
          run(async () => {
            await request("/alerts/" + alert.id + "/ack", "POST");
            onDone?.();
          })
        }
      >
        Reconhecer
      </button>
      {error && <span role="alert">{error}</span>}
    </>
  );
}
export function Logs({
  alerts,
  devices,
  initial,
  active,
}: {
  alerts: boolean;
  devices: Device[];
  initial: string;
  active: Alert[];
}) {
  const [selected, setSelected] = useState(initial),
    [offset, setOffset] = useState(0),
    [refresh, setRefresh] = useState(0);
  const [page, setPage] = useState<Page<Reading | Alert>>();
  const [error, setError] = useState("");
  const size = 25;
  const through = useRef<number | undefined>(undefined);
  const status = alerts
    ? active.map((a) => a.id + "-" + a.acknowledged_at + a.status).join()
    : "";
  useEffect(() => {
    let current = true;
    if (alerts && offset === 0) through.current = undefined;
    setError("");
    setPage(undefined);
    const url =
      (alerts ? "/alerts" : "/history") +
      "?limit=" +
      size +
      "&offset=" +
      offset +
      (through.current !== undefined ? "&through=" + through.current : "") +
      (selected ? "&device_id=" + encodeURIComponent(selected) : "");
    request<Page<Reading | Alert>>(url)
      .then((r) => {
        if (current) {
          through.current = r.through;
          setPage(r);
        }
      })
      .catch((e) => {
        if (current) setError(e.message);
      });
    return () => {
      current = false;
    };
  }, [selected, offset, alerts, refresh, status]);
  const names = new Map(devices.map((d) => [d.device_id, label(d)]));
  const reload = () => {
    through.current = undefined;
    setRefresh((k) => k + 1);
    setOffset(0);
  };
  return (
    <section className="panel logs">
      <div className="between flex-wrap gap-2 p-5">
        <select
          aria-label="Dispositivo"
          value={selected}
          onChange={(e) => {
            through.current = undefined;
            setSelected(e.target.value);
            setOffset(0);
          }}
        >
          <option value="">Todos os dispositivos</option>
          {devices.map((d) => (
            <option value={d.device_id} key={d.device_id}>
              {label(d)}
            </option>
          ))}
        </select>
        <div className="flex gap-2">
          <button className="btn" onClick={reload}>
            <RefreshCw />
            Atualizar
          </button>
          {!alerts && (
            <button
              disabled={!page?.items.length}
              className="btn"
              onClick={() => exportCSV(page!.items as Reading[])}
              title="Baixar esta página em CSV"
            >
              <Download />
              CSV
            </button>
          )}
        </div>
      </div>
      {error ? (
        <p role="alert">{error}</p>
      ) : !page ? (
        <p>Carregando…</p>
      ) : !page.items.length ? (
        <p>
          {alerts
            ? "Nenhum alerta registrado."
            : "Nenhuma leitura nesta página."}
        </p>
      ) : (
        <div className="overflow-auto">
          <table>
            <thead>
              <tr>
                {(alerts
                  ? ["Abertura", "Dispositivo", "Alerta", "Limite", "Situação"]
                  : [
                      "Data e hora",
                      "Dispositivo",
                      "Origem",
                      "BPM",
                      "SpO₂ (%)",
                      "Passos",
                      "Bateria (%)",
                    ]
                ).map((x) => (
                  <th key={x}>{x}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {page.items.map((r) =>
                "kind" in r ? (
                  <tr key={r.id}>
                    <td>{stamp(r.opened_at)}</td>
                    <td>{names.get(r.device_id) || r.device_id}</td>
                    <td>
                      {describe(r)}
                      {!r.resolved_at && alertState(r) && (
                        <p>{alertState(r)}</p>
                      )}
                    </td>
                    <td>{r.threshold}</td>
                    <td>
                      <Ack alert={r} onDone={() => setRefresh((k) => k + 1)} />
                    </td>
                  </tr>
                ) : (
                  <tr key={r.id}>
                    <td>{stamp(r.timestamp)}</td>
                    <td>{names.get(r.device_id) || r.device_id}</td>
                    <td>{protocols[r.protocol] || r.protocol}</td>
                    {[r.hr_bpm, r.spo2, r.steps, r.battery].map((v, i) => (
                      <td key={i}>{format(v)}</td>
                    ))}
                  </tr>
                ),
              )}
            </tbody>
          </table>
        </div>
      )}
      <div className="between p-5">
        <small>Página {1 + offset / size}</small>
        <div className="flex gap-2">
          <button
            className="btn"
            disabled={!offset}
            onClick={() => setOffset(offset - size)}
          >
            <ArrowLeft />
            Anterior
          </button>
          <button
            className="btn"
            disabled={!page?.more}
            onClick={() => setOffset(offset + size)}
          >
            Próxima
            <ArrowRight />
          </button>
        </div>
      </div>
    </section>
  );
}
