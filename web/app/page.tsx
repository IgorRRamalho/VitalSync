"use client";
import { useState, useRef, useCallback, useEffect } from "react";
import {
  Search,
  Rewind,
  Workflow,
  FlaskConical,
  SlidersHorizontal,
  LayoutGrid,
  History,
  Bell,
  LogOut,
  RotateCcw,
  Activity,
  Plus,
  Radio,
  ArrowRight,
  KeyRound,
  MonitorSmartphone,
  Sun,
  Moon,
  ClipboardList,
} from "lucide-react";
import { Workflows } from "./workflows";
import { Lab } from "./lab";
import { Replay } from "./replay";
import {
  preview,
  groupList,
  alertTitle,
  request,
  useHub,
  label,
  type Device,
} from "./data";
import { Brand, Card, useTask, Watch as Band } from "./ui";
import { Details, RulesDialog } from "./forms";
import { Logs } from "./logs";
import { Showcase } from "./showcase";
import { Signals, IntegrationGuide } from "./signals";
import { Summary } from "./summary";
import { BrowserBridge } from "./bluetooth";

function Login({ enter }: { enter: (s: string) => void }) {
  const { busy, run, error } = useTask();
  const [key, setKey] = useState("");
  return (
    <main className="login">
      <form
        className="panel"
        onSubmit={(e) => {
          e.preventDefault();
          run(async () => {
            await request("/snapshot", "GET", undefined, key.trim());
            enter(key.trim());
          });
        }}
      >
        <Brand />
        <div className="my-8">
          <h1>Acessar painel</h1>
          <p>Use a chave do seu servidor VitalSync.</p>
        </div>
        <label className="block mb-2" htmlFor="key">
          Chave de acesso
        </label>
        <div className="field">
          <KeyRound />
          <input
            id="key"
            placeholder="Cole sua chave"
            type="password"
            autoComplete="current-password"
            autoFocus
            required
            value={key}
            onChange={(e) => setKey(e.target.value)}
          />
        </div>
        {error && <p role="alert">{error}</p>}
        <button
          className="btn primary mt-4 w-full"
          disabled={busy || !key.trim()}
        >
          {busy ? "Conectando…" : "Entrar"}
          <ArrowRight />
        </button>
        <p className="text-center mt-6">
          No servidor, execute <code>./vitalsync key</code>
        </p>
      </form>
    </main>
  );
}
const sections = [
  { title: "Visão geral", icon: LayoutGrid },
  { title: "Histórico", icon: History },
  { title: "Alertas", icon: Bell },
  { title: "Replay", icon: Rewind },
  { title: "Automações", icon: Workflow },
  { title: "Laboratório", icon: FlaskConical },
];
function Hub({ token, logout }: { token: string; logout: () => void }) {
  const { data, live, now } = useHub(token, logout);
  const [tab, setTab] = useState(0),
    [dialog, setDialog] = useState(""),
    [selected, setSelected] = useState(""),
    [search, setSearch] = useState(""),
    [group, setGroup] = useState(""),
    [filter, setFilter] = useState("all"),
    [dark, setDark] = useState(true);
  useEffect(() => {
    setDark(localStorage.getItem("theme") !== "light");
  }, []);
  useEffect(() => {
    document.documentElement.classList.toggle("dark", dark);
  }, [dark]);
  const [notifying, setNotifying] = useState(false);
  const [noticeError, setNoticeError] = useState("");
  async function toggle() {
    setNoticeError("");
    if (notifying) {
      setNotifying(false);
      return;
    }
    try {
      if (
        !("Notification" in window) ||
        (await Notification.requestPermission()) !== "granted"
      )
        throw Error();
      setNotifying(true);
    } catch {
      setNoticeError(
        "Notificações indisponíveis ou bloqueadas neste navegador.",
      );
    }
  }
  const previous = useRef<Set<number>>(new Set());
  useEffect(() => {
    if (!data) return;
    if (
      notifying &&
      "Notification" in window &&
      Notification.permission === "granted"
    ) {
      for (const a of data.alerts)
        if (
          !previous.current.has(a.id) &&
          (!data.viewer ||
            !a.policy?.recipient ||
            a.policy.recipient === data.viewer)
        ) {
          try {
            new Notification("VitalSync · " + alertTitle(a), {
              body: a.device_id,
              tag: "alert-" + a.id,
            });
          } catch {
            setNoticeError("O navegador não conseguiu exibir o aviso.");
            setNotifying(false);
          }
        }
    }
    previous.current = new Set(data.alerts.map((a) => a.id));
  }, [data, notifying]);
  function go(n: number, id = "") {
    setDialog("");
    setSelected(id);
    setTab(n);
  }
  const close = () => setDialog("");
  if (!data)
    return (
      <main className="login">
        <div className="text-center">
          <Brand />
          <p className="my-6">
            {preview ? "Preparando painel…" : "Conectando ao servidor…"}
          </p>
          <button className="btn" onClick={logout}>
            Sair
          </button>
        </div>
      </main>
    );
  const sample = data.devices.find((d) => d.device_id === "sensor-04");
  const active = data.alerts.filter((a) => !a.acknowledged_at).length;
  const visible = data.devices.filter((d: Device) => {
    const matches = (
      label(d) +
      " " +
      d.device_id +
      " " +
      d.protocol +
      " " +
      (d.person || "") +
      " " +
      (d.group || "")
    )
      .toLowerCase()
      .includes(search.toLowerCase().trim());
    const online = now - d.timestamp < data.rules.silence_seconds;
    return (
      matches &&
      (!group || d.group === group) &&
      (filter === "all" ||
        (filter === "active" && online) ||
        (filter === "offline" && !online) ||
        (filter === "alerts" &&
          data.alerts.some((a) => a.device_id === d.device_id)))
    );
  });
  const detail = data.devices.find((d) => selected === d.device_id);
  return (
    <>
      <header>
        <div className="wrap bar">
          <Brand />
          <nav>
            {sections
              .slice(0, data.viewer ? 1 : undefined)
              .map(({ title, icon: Icon }, i) => (
                <button
                  key={i}
                  onClick={() => go(i)}
                  aria-current={i === tab ? "page" : undefined}
                >
                  <Icon />
                  {title}
                  {i === 2 && active > 0 && <b>{active}</b>}
                </button>
              ))}
          </nav>
          <div className="tools">
            <span className={"live " + (live ? "" : "lost")}>
              <i />
              {preview ? "Demo" : live ? "Ao vivo" : "Reconectando"}
            </span>
            <button
              className="icon"
              title={dark ? "Tema claro" : "Tema escuro"}
              aria-label="Alternar tema"
              onClick={() => {
                localStorage.setItem("theme", dark ? "light" : "dark");
                setDark(!dark);
              }}
            >
              {dark ? <Sun /> : <Moon />}
            </button>
            <button
              className="icon"
              title={preview ? "Reiniciar demo" : "Sair"}
              aria-label="Sair"
              onClick={logout}
            >
              {preview ? <RotateCcw /> : <LogOut />}
            </button>
          </div>
        </div>
      </header>
      <main className="wrap">
        {!live && (
          <p className="notice">
            Conexão interrompida. As leituras abaixo podem estar desatualizadas.
          </p>
        )}
        {data.viewer && (
          <div className="between flex-wrap gap-2 mb-4">
            <p>Acesso de leitura · {data.viewer}</p>
            <button className="btn small" onClick={toggle}>
              {notifying ? "Desativar avisos" : "Ativar avisos"}
            </button>
          </div>
        )}
        {preview && (
          <div className="sample-bar">
            <div>
              <strong>Demo interativa</strong> · Dados fictícios{" "}
              <a
                href="https://github.com/IgorRRamalho/VitalSync"
                target="_blank"
                rel="noreferrer"
              >
                GitHub ↗
              </a>
            </div>
            <select
              aria-label="Cenário da demo"
              title="Trocar de cenário reinicia os dados"
              defaultValue="0"
              onChange={(e) => {
                go(0);
                setSearch("");
                setFilter("all");
                setGroup("");
                void request(
                  "/preview/scenario",
                  "POST",
                  Number(e.target.value),
                );
              }}
            >
              <option value="0">Wearables</option>
              <option value="1">Segurança em campo</option>
              <option value="2">Clínica</option>
              <option value="3">Academia</option>
            </select>
          </div>
        )}
        {preview && tab === 0 && (
          <Showcase
            data={data}
            inspect={(id) => {
              setSelected(id);
              setDialog("details");
            }}
          />
        )}
        {noticeError && <p role="alert">{noticeError}</p>}
        <div className="between heading" key={`heading-${tab}`}>
          <Signals />
          <div>
            <h1>
              {
                [
                  "Monitoramento",
                  "Histórico de leituras",
                  "Registro de alertas",
                  "Replay de sessão",
                  "Automações",
                  "Laboratório Bluetooth",
                ][tab]
              }
            </h1>
            <p>
              {tab === 0
                ? new Date(now * 1000).toLocaleDateString("pt-BR", {
                    weekday: "long",
                    day: "numeric",
                    month: "long",
                    year: "numeric",
                  })
                : tab === 1
                  ? "Cada linha representa uma leitura recebida. Exporte a página atual em CSV."
                  : tab === 2
                    ? "Reconhecer registra a revisão. Uma leitura vencida mantém o alerta em aberto."
                    : tab === 3
                      ? "Volte a um evento e veja o que aconteceu antes e depois."
                      : tab === 4
                        ? "Combine métricas e defina quem acompanha cada evento."
                        : "Veja como o VitalSync traduz o código da pulseira em uma medição."}
            </p>
            {tab === 0 && !data.viewer && <IntegrationGuide data={data} />}
          </div>
          <div className="flex gap-2.5 actions">
            {!data.viewer && (tab === 0 || tab === 2 || tab === 4) && (
              <button className="btn" onClick={() => setDialog("rules")}>
                <SlidersHorizontal />
                Regras<span className="-ml-1 hidden sm:inline"> de alerta</span>
              </button>
            )}
            {tab === 0 && preview && sample && (
              <button
                className="btn primary"
                onClick={() => {
                  setSearch("");
                  setFilter("all");
                  setGroup("");
                  void request("/preview/peak", "POST");
                }}
              >
                <Activity />
                {sample.hr_bpm === 178 ? "Encerrar pico" : "Simular 178 bpm"}
              </button>
            )}
            {tab === 0 && !preview && !data.viewer && (
              <button
                className="btn primary"
                onClick={() => setDialog("connect")}
              >
                <Plus />
                Conectar dispositivo
              </button>
            )}
          </div>
        </div>
        {tab === 0 ? (
          <>
            <Summary
              data={data}
              now={now}
              alerts={() => (data.viewer ? setFilter("alerts") : go(2))}
            />
            {preview && sample && (
              <div className="loss">
                <span>
                  <Radio /> {label(sample)} ·{" "}
                  {data.loss === "live"
                    ? "Simular perda de leitura"
                    : data.loss === "offline"
                      ? "Transmissão pausada"
                      : "Só a bateria está chegando"}
                </span>
                <select
                  aria-label="Sinal da Pulseira 04"
                  value={data.loss}
                  onChange={(e) =>
                    void request("/preview/loss", "POST", e.target.value)
                  }
                >
                  <option value="live">Sinal completo</option>
                  <option value="stale">Pausar batimentos</option>
                  <option value="offline">Pausar tudo</option>
                </select>
                {data.loss !== "live" && (
                  <small>
                    O estado muda em até {data.rules.silence_seconds + 2} s.
                  </small>
                )}
              </div>
            )}
            <div className="between toolbar">
              <h2>
                Dispositivos <span className="count">{visible.length}</span>
              </h2>
              {!!data.devices.length && (
                <div className="flex gap-2 filters">
                  <div className="field">
                    <Search />
                    <input
                      aria-label="Buscar dispositivo"
                      type="search"
                      placeholder="Buscar dispositivo"
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                    />
                  </div>
                  {!data.viewer && (group || groupList(data).length > 0) && (
                    <select
                      aria-label="Grupo"
                      value={group}
                      onChange={(e) => setGroup(e.target.value)}
                    >
                      <option value="">Todos os grupos</option>
                      {groupList(data).map((g) => (
                        <option key={g}>{g}</option>
                      ))}
                    </select>
                  )}
                  <select
                    aria-label="Filtrar por status"
                    value={filter}
                    onChange={(e) => setFilter(e.target.value)}
                  >
                    <option value="all">Todos os status</option>
                    <option value="active">Ativos</option>
                    <option value="alerts">Com alerta</option>
                    <option value="offline">Sem sinal</option>
                  </select>
                </div>
              )}
            </div>
            {visible.length ? (
              <section className="cards">
                {visible.map((d) => (
                  <Card
                    key={d.device_id}
                    device={d}
                    alerts={data.alerts.filter(
                      (a) => a.device_id === d.device_id,
                    )}
                    timeout={data.rules.silence_seconds}
                    now={now}
                    open={() => {
                      setSelected(d.device_id);
                      setDialog("details");
                    }}
                  />
                ))}
              </section>
            ) : (
              <section className="empty panel">
                {data.devices.length ? (
                  <>
                    <ClipboardList />
                    <h2>Nenhum dispositivo encontrado</h2>
                    <button
                      className="btn"
                      onClick={() => {
                        setSearch("");
                        setFilter("all");
                        setGroup("");
                      }}
                    >
                      Limpar filtros
                    </button>
                  </>
                ) : (
                  <>
                    <div className="link-art">
                      <Band protocol="gatt" />
                      <Radio />
                      <MonitorSmartphone />
                    </div>
                    {preview ? (
                      <button className="btn" onClick={logout}>
                        Restaurar dispositivos
                      </button>
                    ) : (
                      <>
                        <h2>Conecte o primeiro dispositivo</h2>
                        <p>
                          Use Bluetooth ou envie leituras pela API.
                          <br />
                          Os dados aparecerão aqui em tempo real.
                        </p>
                        <button
                          className="btn"
                          onClick={() => setDialog("connect")}
                        >
                          Ver opções de conexão
                          <ArrowRight />
                        </button>
                      </>
                    )}
                  </>
                )}
              </section>
            )}
          </>
        ) : tab === 3 ? (
          <Replay data={data} />
        ) : tab === 4 ? (
          <Workflows data={data} notifying={notifying} toggle={toggle} />
        ) : tab === 5 ? (
          <Lab data={data} />
        ) : (
          <Logs
            key={`logs-${tab}-${selected}`}
            initial={selected}
            devices={data.devices}
            active={data.alerts}
            alerts={tab === 2}
          />
        )}
        {!preview && (
          <BrowserBridge visible={dialog === "connect"} close={close} />
        )}
      </main>
      {dialog === "rules" && <RulesDialog data={data} close={close} />}
      {dialog === "details" && detail && (
        <Details
          device={detail}
          data={data}
          close={close}
          history={() => go(1, selected)}
        />
      )}
    </>
  );
}
export default function Page() {
  const [token, setToken] = useState<string | null>(null);
  useEffect(() => {
    if (!preview) setToken(sessionStorage.getItem("key") || "");
  }, []);
  const logout = useCallback(() => {
    sessionStorage.removeItem("key");
    setToken("");
  }, []);
  if (preview) return <Hub token="" logout={() => location.reload()} />;
  if (token === null) return null;
  return token ? (
    <Hub token={token} logout={logout} />
  ) : (
    <Login
      enter={(key) => {
        sessionStorage.setItem("key", key);
        setToken(key);
      }}
    />
  );
}
