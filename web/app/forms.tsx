import { useState } from "react";
import {
  Bluetooth,
  Code2,
  ExternalLink,
  ArrowRight,
  Trash2,
} from "lucide-react";
import {
  type Device,
  type Snapshot,
  type Rules,
  preview,
  describe,
  alertState,
  groupList,
  request,
  format,
  label,
  protocols,
  stamp,
} from "./data";
import { Modal, Watch, Spark, useTask } from "./ui";
import { Ack } from "./logs";

export function RulesDialog({
  data,
  close,
}: {
  data: Snapshot;
  close: () => void;
}) {
  const { busy, error, run } = useTask();
  const options: [keyof Rules, string, number, number][] = [
    ["hr_limit", "Frequência acima de (bpm)", 1, 300],
    ["battery_limit", "Bateria igual ou abaixo de (%)", 0, 100],
    ["silence_seconds", "Sem sinal por (segundos)", 10, 604800],
    ["stationary_minutes", "Sem novos passos (minutos, 0 desativa)", 0, 1440],
  ];

  return (
    <Modal title="Regras de alerta" close={close}>
      <p>
        Os limites valem para todos os dispositivos. Configure de acordo com sua
        operação.
      </p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const values = new FormData(e.currentTarget);
          run(async () => {
            await request(
              "/rules",
              "PUT",
              Object.fromEntries(
                options.map(([k]) => [k, Number(values.get(k))]),
              ),
            );
            close();
          });
        }}
      >
        {options.map(([k, text, min, max]) => (
          <label className="between setting" key={k}>
            {text}
            <input
              name={k}
              required
              type="number"
              defaultValue={data.rules[k]}
              min={min}
              max={max}
            />
          </label>
        ))}
        <div className="hint my-5">
          {preview ? (
            <p>
              As alterações valem só nesta aba. Instale o VitalSync para enviar
              webhooks.
            </p>
          ) : (
            <>
              <strong>Webhook {data.webhook ? "ativo" : "desativado"}</strong>
              <p>
                {data.webhook
                  ? (data.deliveries.sent || 0) +
                    " enviados · " +
                    (data.deliveries.pending || 0) +
                    " pendentes · " +
                    (data.deliveries.failed || 0) +
                    " falhas"
                  : "Defina WEBHOOK_URL no servidor para enviar os eventos de abertura e encerramento."}
              </p>
              {!!data.deliveries.failed && data.webhook && (
                <button
                  type="button"
                  className="btn"
                  disabled={busy}
                  onClick={() =>
                    run(async () => {
                      await request("/webhooks/retry", "POST");
                    })
                  }
                >
                  Reenviar falhas
                </button>
              )}
            </>
          )}
        </div>
        {error && <p role="alert">{error}</p>}
        <button className="btn primary w-full" disabled={busy}>
          Salvar regras
        </button>
      </form>
    </Modal>
  );
}
export function Details({
  device: d,
  data,
  close,
  history,
}: {
  device: Device;
  data: Snapshot;
  close: () => void;
  history: () => void;
}) {
  const [name, setName] = useState(label(d)),
    [remove, setRemove] = useState(false);
  const { busy, run, error } = useTask();
  const path = "/devices/" + encodeURIComponent(d.device_id);
  const rows: [string, string, string][] = [
    ["hr_bpm", "Frequência", " bpm"],
    ["spo2", "SpO₂", "%"],
    ["steps", "Passos", ""],
    ["battery", "Bateria", "%"],
  ];
  return (
    <Modal title="Detalhes do dispositivo" close={close}>
      <div className="flex gap-3 items-center">
        <Watch protocol={d.protocol} />
        <div className="min-w-0">
          <strong className="truncate block">{d.device_id}</strong>
          <p>{protocols[d.protocol] || d.protocol}</p>
        </div>
      </div>
      {!data.viewer && (
        <form
          className="flex gap-2 my-4"
          onSubmit={(e) => {
            e.preventDefault();
            run(async () => {
              await request(path, "PUT", { name: name.trim() });
              close();
            });
          }}
        >
          <input
            aria-label="Nome do dispositivo"
            required
            maxLength={56}
            className="min-w-0 flex-1"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <button
            disabled={busy || !name.trim() || name === label(d)}
            className="btn"
          >
            Renomear
          </button>
        </form>
      )}
      {data.viewer ? (
        <p className="my-4">
          {d.group} · {d.person}
        </p>
      ) : (
        <form
          className="profile"
          onSubmit={(e) => {
            e.preventDefault();
            const form = new FormData(e.currentTarget);
            run(async () => {
              await request(path + "/profile", "PUT", Object.fromEntries(form));
              close();
            });
          }}
        >
          <label>
            Grupo
            <input
              name="group"
              list="teams"
              placeholder="Ex. Equipe A"
              maxLength={48}
              defaultValue={d.group}
            />
          </label>
          <datalist id="teams">
            {groupList(data).map((g) => (
              <option key={g} value={g} />
            ))}
          </datalist>
          <label>
            Pessoa
            <input
              name="person"
              placeholder="Ex. Atleta 08"
              maxLength={48}
              defaultValue={d.person}
            />
          </label>
          <button className="btn" disabled={busy}>
            Salvar
          </button>
        </form>
      )}
      {data.alerts
        .filter((a) => a.device_id === d.device_id)
        .map((a) => (
          <div className="between notice" key={a.id}>
            <span>
              {describe(a)}
              <br />
              {alertState(a)}
            </span>
            {!data.viewer && <Ack alert={a} />}
          </div>
        ))}
      {d.trend.length > 1 && (
        <div className="my-4">
          <small>Últimas {d.trend.length} leituras de frequência · bpm</small>
          <Spark values={d.trend} />
        </div>
      )}
      {rows.map(([k, title, unit]) => (
        <div key={k} className="between detail">
          <span>{title}</span>
          <b>
            {d.times[k]
              ? format(
                  d[
                    k as keyof Pick<
                      Device,
                      "battery" | "steps" | "spo2" | "hr_bpm"
                    >
                  ],
                ) + unit
              : "—"}
          </b>
          <small>{d.times[k] ? stamp(d.times[k]) : "Sem leitura"}</small>
        </div>
      ))}
      {!data.viewer && (
        <>
          <button className="btn primary my-4 w-full" onClick={history}>
            Ver histórico
            <ArrowRight />
          </button>
          {error && <p role="alert">{error}</p>}
          {remove ? (
            <div className="hint">
              <p>
                Apagar todas as leituras e alertas deste dispositivo? A exclusão
                é permanente. Pare o envio na origem para evitar um novo
                cadastro.
              </p>
              <div className="flex justify-end gap-2 mt-3">
                <button className="btn" onClick={() => setRemove(false)}>
                  Cancelar
                </button>
                <button
                  className="btn danger"
                  disabled={busy}
                  onClick={() =>
                    run(async () => {
                      await request(path, "DELETE");
                      close();
                    })
                  }
                >
                  Apagar tudo
                </button>
              </div>
            </div>
          ) : (
            <button className="btn text w-full" onClick={() => setRemove(true)}>
              <Trash2 />
              Excluir dispositivo
            </button>
          )}
        </>
      )}
    </Modal>
  );
}

export function Connect({
  close,
  children,
}: {
  close: () => void;
  children: React.ReactNode;
}) {
  const [ble, setBle] = useState(true);
  return (
    <Modal title="Conectar dispositivo" close={close}>
      <div className="flex gap-2 mb-5">
        <button
          className={"btn flex-1 " + (ble ? "picked" : "")}
          onClick={() => setBle(true)}
        >
          <Bluetooth />
          Bluetooth
        </button>
        <button
          className={"btn flex-1 " + (!ble ? "picked" : "")}
          onClick={() => setBle(false)}
        >
          <Code2 />
          API REST
        </button>
      </div>
      {ble ? (
        <>
          {children}
          <h3>Coletor Bluetooth</h3>
          <p>
            Na pasta do projeto, use um computador com Bluetooth e Python 3.11
            perto da pulseira. Ative o sensor e localize o endereço.
          </p>
          <pre>
            {
              "python3 -m venv .venv\n. .venv/bin/activate\npip install -r edge/requirements.txt\npython edge/collector.py --scan"
            }
          </pre>
          <p>
            Para um sensor GATT, substitua ENDERECO pelo identificador
            encontrado. O coletor usa o servidor local na porta 3082.
          </p>
          <pre>
            {
              'export INGEST_KEY="$(./vitalsync ingest-key)"\npython edge/collector.py --device sensor-01 --address ENDERECO'
            }
          </pre>
        </>
      ) : (
        <>
          <h3>Enviar pelo aplicativo</h3>
          <p>
            Seu aplicativo precisa de permissão para ler os dados. Envie uma
            medição por requisição ou um lote de amostras de frequência.
          </p>
          <pre>
            {"POST /api/v1/telemetry/health-connect\nAuthorization: Bearer <INGEST_KEY>\nContent-Type: application/json\n\n" +
              JSON.stringify(
                {
                  device_id: "sensor-01",
                  protocol: "health-connect",
                  hr_bpm: 78,
                  steps: 1023,
                },
                null,
                2,
              )}
          </pre>
          <p>
            Obtenha a chave de envio no servidor com{" "}
            <code>./vitalsync ingest-key</code>. Guarde a chave do painel
            separadamente.
          </p>
        </>
      )}
      <p className="hint my-4">
        O dispositivo aparece automaticamente após a primeira leitura.
      </p>
      <a className="btn w-full" href="/docs" target="_blank" rel="noreferrer">
        Documentação da API
        <ExternalLink />
      </a>
    </Modal>
  );
}
