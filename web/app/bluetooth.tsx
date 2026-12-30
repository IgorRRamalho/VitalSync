import { useEffect, useRef, useState } from "react";
import { Bluetooth } from "lucide-react";
import { request } from "./data";
import { Connect } from "./forms";

export function BrowserBridge({
  visible,
  close,
}: {
  visible: boolean;
  close: () => void;
}) {
  const connections = useRef(new Map<string, BluetoothDevice>());
  const [device, setDevice] = useState(""),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const [ids, setIds] = useState<string[]>([]);
  useEffect(() => {
    const links = connections.current;
    return () => {
      for (const device of links.values()) device.gatt?.disconnect();
      links.clear();
    };
  }, []);
  async function pair() {
    let sensor: BluetoothDevice | undefined;
    setError("");
    setBusy(true);
    try {
      const id = device.trim();
      if (connections.current.has(id)) throw Error("ID em uso");
      sensor = await navigator.bluetooth.requestDevice({
        filters: [{ services: [0x180d] }],
        optionalServices: [0x180f],
      });
      if ([...connections.current.values()].some((d) => d.id === sensor?.id)) {
        setError("Este sensor já está conectado.");
        return;
      }
      const server = await sensor.gatt!.connect();
      const service = await server.getPrimaryService(0x180d);
      const heart = await service.getCharacteristic(0x2a37);
      const send = (characteristic: string, view: DataView) => {
        const hex = Array.from(
          new Uint8Array(view.buffer, view.byteOffset, view.byteLength),
          (n) => n.toString(16).padStart(2, "0"),
        ).join("");
        request("/telemetry/ble", "POST", {
          device_id: id,
          protocol: "gatt",
          characteristic,
          hex,
        }).catch(() =>
          setError(
            "Falha no envio de " +
              id +
              ". Confira o contato do sensor e a conexão.",
          ),
        );
      };
      sensor.addEventListener(
        "gattserverdisconnected",
        () => {
          connections.current.delete(id);
          setIds([...connections.current.keys()]);
        },
        { once: true },
      );
      heart.addEventListener("characteristicvaluechanged", () => {
        if (heart.value) send("2a37", heart.value);
      });
      await heart.startNotifications();
      connections.current.set(id, sensor);
      setIds([...connections.current.keys()]);
      setDevice("");
      try {
        const battery = await (
          await server.getPrimaryService(0x180f)
        ).getCharacteristic(0x2a19);
        if (battery.properties.read) send("2a19", await battery.readValue());
        if (battery.properties.notify) {
          battery.addEventListener("characteristicvaluechanged", () => {
            if (battery.value) send("2a19", battery.value);
          });
          await battery.startNotifications();
        }
      } catch {
        /* Battery service is optional. */
      }
    } catch {
      sensor?.gatt?.disconnect();
      setError(
        "Não foi possível conectar. Verifique o identificador, as permissões e o serviço de frequência cardíaca.",
      );
    } finally {
      setBusy(false);
    }
  }
  if (!visible)
    return error ? (
      <button className="notice mt-4" onClick={() => setError("")}>
        {error} · Fechar
      </button>
    ) : null;
  return (
    <Connect close={close}>
      <div className="hint mb-5">
        <h3>Bluetooth nesta aba</h3>
        {navigator.bluetooth ? (
          <>
            <p>
              Use um sensor de frequência GATT e mantenha a aba aberta. Escolha
              um identificador único.
            </p>
            <form
              className="flex gap-2 mt-3"
              onSubmit={(e) => {
                e.preventDefault();
                pair();
              }}
            >
              <input
                required
                className="min-w-0 flex-1"
                aria-label="ID do sensor"
                placeholder="sensor-01"
                pattern="[a-zA-Z0-9][a-zA-Z0-9_.:\-]{0,63}"
                value={device}
                onChange={(e) => setDevice(e.target.value)}
              />
              <button
                disabled={busy || !device.trim() || ids.includes(device)}
                className="btn primary"
              >
                <Bluetooth />
                {busy ? "Pareando…" : "Parear"}
              </button>
            </form>
            {ids.map((id) => (
              <div key={id} className="between mt-3">
                {id}
                <button
                  className="btn small"
                  onClick={() =>
                    connections.current.get(id)?.gatt?.disconnect()
                  }
                >
                  Desconectar
                </button>
              </div>
            ))}
            {error && <p role="alert">{error}</p>}
          </>
        ) : (
          <p>
            Bluetooth indisponível neste navegador. Use o coletor abaixo ou um
            navegador com Web Bluetooth em localhost ou HTTPS.
          </p>
        )}
      </div>
    </Connect>
  );
}
