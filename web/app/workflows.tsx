import { useState } from "react";
import {
  Plus,
  X,
  CircuitBoard,
  BellRing,
  Users,
  KeyRound,
  Trash2,
  Radio,
} from "lucide-react";
import {
  type Snapshot,
  type Condition,
  type Rule,
  type Metric,
  metrics,
  ops,
  units,
  request,
  label,
  groupList,
  preview,
} from "./data";
import { useTask } from "./ui";

const bounds = { hr_bpm: 300, battery: 100, spo2: 100, steps: 4294967295 };
export const testsText = (rule: Rule) =>
  rule.conditions
    .map(
      (c) =>
        metrics[c.metric] +
        " " +
        ops[c.operator] +
        " " +
        c.value +
        units[c.metric],
    )
    .join(" e ");
const seed: Condition = { metric: "hr_bpm", operator: "gt", value: 150 };
export function Workflows({
  data,
  notifying,
  toggle,
}: {
  data: Snapshot;
  notifying: boolean;
  toggle: () => void;
}) {
  const { busy, error, run } = useTask();
  const [tests, setTests] = useState<Condition[]>([seed]);
  const [message, setMessage] = useState("");
  const [confirm, setConfirm] = useState<number>();

  const update = (i: number, patch: Partial<Condition>) =>
    setTests(tests.map((c, k) => (k === i ? { ...c, ...patch } : c)));
  const groups = groupList(data);
  return (
    <div className="studio">
      <form
        className="panel sheet"
        onSubmit={(e) => {
          e.preventDefault();
          const f = e.currentTarget,
            form = new FormData(f),
            scope = String(form.get("scope"));
          const config = {
            name: String(form.get("name")).trim(),
            conditions: tests,
            duration: Number(form.get("duration")),
            device_id: scope.startsWith("d:") ? scope.slice(2) : null,
            group: scope.startsWith("g:") ? scope.slice(2) : "",
            webhook: !!form.get("webhook"),
            recipient: String(form.get("recipient")).trim(),
          };
          setMessage("");
          run(async () => {
            await request("/automations", "POST", config);
            f.reset();
            setTests([seed]);
            setMessage(
              "Regra criada. O painel acompanha as próximas leituras.",
            );
          });
        }}
      >
        <h2>
          <CircuitBoard /> Nova automação
        </h2>
        <div className="pair">
          <label>
            Nome
            <input
              required
              pattern=".*\S.*"
              maxLength={48}
              name="name"
              placeholder="Ex. Corrida intensa"
            />
          </label>
          <label>
            Aplicar a
            <select name="scope">
              <option value="">Todos os dispositivos</option>
              {groups.map((g) => (
                <option key={g} value={"g:" + g}>
                  Grupo · {g}
                </option>
              ))}
              {data.devices.map((d) => (
                <option key={d.device_id} value={"d:" + d.device_id}>
                  {label(d)}
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className="rule-track">
          {tests.map((c, i) => (
            <div key={i}>
              <strong>{i ? "E" : "Quando"}</strong>
              <div className="condition">
                <select
                  aria-label={"Métrica " + (i + 1)}
                  value={c.metric}
                  onChange={(e) => {
                    const metric = e.target.value as Metric;
                    update(i, {
                      metric,
                      value:
                        metric === "battery"
                          ? 15
                          : metric === "spo2"
                            ? 95
                            : metric === "steps"
                              ? 10000
                              : 150,
                    });
                  }}
                >
                  {Object.entries(metrics).map(([m, t]) => (
                    <option key={m} value={m}>
                      {t}
                    </option>
                  ))}
                </select>
                <select
                  aria-label={"Comparação " + (i + 1)}
                  value={c.operator}
                  onChange={(e) =>
                    update(i, {
                      operator: e.target.value as Condition["operator"],
                    })
                  }
                >
                  {Object.entries(ops).map(([k, x]) => (
                    <option key={k} value={k}>
                      {x}
                    </option>
                  ))}
                </select>
                <input
                  aria-label={"Limite " + (i + 1)}
                  type="number"
                  required
                  min="0"
                  max={bounds[c.metric]}
                  step={c.metric === "spo2" ? 0.1 : 1}
                  value={Number.isNaN(c.value) ? "" : c.value}
                  onChange={(e) => update(i, { value: e.target.valueAsNumber })}
                />
                {tests.length > 1 && (
                  <button
                    aria-label="Remover condição"
                    className="icon"
                    type="button"
                    onClick={() => setTests(tests.filter((_, k) => k !== i))}
                  >
                    <X />
                  </button>
                )}
              </div>
            </div>
          ))}
          {tests.length < 4 && (
            <button
              type="button"
              className="btn text"
              onClick={() =>
                setTests([
                  ...tests,
                  { metric: "battery", operator: "lte", value: 20 },
                ])
              }
            >
              <Plus />
              Adicionar condição
            </button>
          )}
          <div className="pair">
            <label>
              Duração mínima (s)
              <input
                type="number"
                name="duration"
                required
                min={0}
                max={86400}
                defaultValue={0}
              />
            </label>
            <label>
              Responsável
              <input
                name="recipient"
                list="observers"
                maxLength={48}
                placeholder="Ex. Turno A"
              />
            </label>
          </div>
          <datalist id="observers">
            {data.viewers.map((v) => (
              <option key={v.id} value={v.name}>
                {v.group}
              </option>
            ))}
          </datalist>
          <small>
            Use o nome de um observador do grupo para avisá-lo no navegador.
            Deixe vazio para avisar todo o grupo.
          </small>
          <strong>Então</strong>
          <p>Registrar o alerta e destacar o dispositivo no painel.</p>
          <label className="switchline">
            <input type="checkbox" name="webhook" defaultChecked /> Encaminhar
            ao webhook
          </label>
          <small>
            {preview
              ? "Na demo, o alerta fica só nesta aba."
              : data.webhook
                ? "O sistema de destino recebe o responsável para encaminhar a notificação."
                : "Defina WEBHOOK_URL no servidor para ativar o envio."}
          </small>
        </div>
        {error && <p role="alert">{error}</p>}
        {message && <p role="status">{message}</p>}
        <button disabled={busy} className="btn primary w-full">
          <Plus />
          Criar automação
        </button>
      </form>
      <div className="stacked">
        <section className="panel sheet">
          <h2>
            <Radio />
            Regras personalizadas{" "}
            <span className="count">{data.automations.length}</span>
          </h2>
          {!data.automations.length && (
            <p>
              Experimente uma regra de frequência acima de 150 bpm para a
              Pulseira 04. Depois, simule um pico na visão geral.
            </p>
          )}
          {data.automations.map((r) => (
            <div className="lineitem" key={r.id}>
              <div>
                <h3>{r.name}</h3>
                <small>
                  {r.group || r.device_id || "Todos"} ·{" "}
                  {r.duration ? r.duration + " s" : "Imediata"}
                  {r.webhook ? " · Webhook" : ""}
                </small>
                <p>{testsText(r)}</p>
                {r.recipient && <small>Responsável · {r.recipient}</small>}
              </div>
              {confirm === r.id ? (
                <div className="flex gap-2">
                  <button
                    className="btn danger small"
                    disabled={busy}
                    onClick={() =>
                      run(async () => {
                        await request("/automations/" + r.id, "DELETE");
                        setConfirm(undefined);
                      })
                    }
                  >
                    Excluir
                  </button>
                  <button
                    className="icon"
                    onClick={() => setConfirm(undefined)}
                  >
                    <X />
                  </button>
                </div>
              ) : (
                <button
                  className="icon"
                  title="Excluir regra"
                  onClick={() => setConfirm(r.id)}
                >
                  <Trash2 />
                </button>
              )}
            </div>
          ))}
        </section>
        <section className="panel sheet">
          <h2>
            <BellRing />
            Notificações
          </h2>
          <p>
            Receba um aviso neste navegador quando uma regra disparar com o
            painel aberto.
          </p>
          <button className="btn" onClick={toggle}>
            {notifying ? "Desativar avisos" : "Ativar avisos"}
          </button>
        </section>
        <Viewers data={data} groups={groups} />
      </div>
    </div>
  );
}

function Viewers({ data, groups }: { data: Snapshot; groups: string[] }) {
  const { busy, run, error } = useTask();
  const [token, setToken] = useState("");
  return (
    <section className="panel sheet">
      <h2>
        <Users />
        Acesso por grupo
      </h2>
      <p>
        O observador acompanha os cartões e os alertas do grupo ao vivo. Para
        criar um grupo, abra um dispositivo e preencha o campo Grupo.
      </p>
      {preview && (
        <small>
          A demo mostra a lista de acessos com nomes fictícios. Chaves reais são
          geradas no servidor instalado.
        </small>
      )}
      {!!groups.length && (
        <form
          className="stacked"
          onSubmit={(e) => {
            e.preventDefault();
            const form = e.currentTarget,
              body = Object.fromEntries(new FormData(form));
            run(async () => {
              const a = await request<{ token?: string }>(
                "/viewers",
                "POST",
                body,
              );
              setToken(a.token || "");
              form.reset();
            });
          }}
        >
          <div className="pair">
            <label>
              Observador
              <input
                name="name"
                required
                maxLength={48}
                placeholder="Ex. Líder 01"
              />
            </label>
            <label>
              Grupo
              <select name="group">
                {groups.map((g) => (
                  <option key={g}>{g}</option>
                ))}
              </select>
            </label>
          </div>
          <button disabled={busy} className="btn">
            <KeyRound />
            {preview ? "Simular acesso" : "Gerar chave de leitura"}
          </button>
        </form>
      )}
      {token && (
        <div className="hint">
          <p>Copie a chave agora. Ela só aparece uma vez.</p>
          <code>{token}</code>
          <button className="btn" onClick={() => setToken("")}>
            Ocultar
          </button>
        </div>
      )}
      {data.viewers.map((v) => (
        <div className="lineitem" key={v.id}>
          <span>
            {v.name} · {v.group}
          </span>
          <button
            disabled={busy}
            className="btn small"
            onClick={() =>
              run(async () => {
                await request("/viewers/" + v.id, "DELETE");
                setToken("");
              })
            }
          >
            Revogar
          </button>
        </div>
      ))}
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
