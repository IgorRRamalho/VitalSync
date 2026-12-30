<p align="center"><img width="100%" src="docs/readme/vitalsync.svg" alt="VitalSync"></p>

<h1 align="center">Open-source bridge for generic smartbands &amp; wearables</h1>

<p align="center">
  <strong>VitalSync</strong> brings heart rate, oxygen saturation, step counts and battery levels to your own server.<br>
  Connect Bluetooth sensors or send readings from an authorized application. Watch the dashboard update and receive alerts by webhook.
</p>

<p align="center">
  <a href="https://igorrramalho.github.io/VitalSync/"><strong>Try the live demo ↗</strong></a><br>
  Explore six sources in your browser and trigger a 178 bpm spike. All readings are simulated and reset on reload.
</p>

<p align="center">
  <a href="#run-with-docker"><img src="docs/readme/docker.svg" alt="Docker Compose"></a>
  <a href="#connect-a-sensor"><img src="docs/readme/ble.svg" alt="Bluetooth LE"></a>
  <a href="#integration"><img src="docs/readme/api.svg" alt="REST and WebSocket"></a>
  <a href="LICENSE"><img src="docs/readme/mit.svg" alt="MIT license"></a>
</p>

<p align="center">
  <a href="#first-reading">First reading</a> ·
  <a href="#protocols">Protocols</a> ·
  <a href="#integration">Integration</a> ·
  <a href="#contribute">Contribute</a> ·
  <a href="README.md"><strong>Português</strong></a>
</p>

![Six sources and one reading above the threshold](docs/readme/dashboard.png)

The screenshot shows synthetic readings in the browser demo. A new installation starts empty. The interface is in Brazilian Portuguese. [View the light theme](docs/readme/light.png).

## Explore the interactive demo

Open [Pulseiras](https://igorrramalho.github.io/VitalSync/#pulseiras) and select a reading to inspect its source. Drag across the watch or use the arrow keys to rotate it. Try a sprint in [Academia](https://igorrramalho.github.io/VitalSync/#academia), record 10,000 steps in [Benefícios](https://igorrramalho.github.io/VitalSync/#beneficios), or interrupt and restore the signal in [Campo](https://igorrramalho.github.io/VitalSync/#campo). The coupon and support ticket illustrate downstream applications. The public demo runs entirely in the browser.

- Click **Simular 178 bpm**, then **Pausar batimentos**. The fourth device keeps sending battery data. After about ten seconds the original alert reports missing measurements. Switch to **Pausar tudo** to simulate a disconnect or **Sinal completo** to resume.
- Open **Replay** and select a spike to isolate its source. Use **Testar limite** to count runs strictly above a hypothetical heart rate threshold and jump to each one. Gaps split runs. No rules change and no alerts fire.
- Combine up to four conditions in **Automações**. Try a heart rate above 150 bpm and battery below 70% for five seconds in Equipe B.
- In **Laboratório**, change `00 B2` to `00 4E` and click **Decodificar**. Inspect the bits and copy the decoded JSON without sending telemetry.
- Select **Como integrar** on the dashboard to preview a training dashboard, a webhook alert, a cross-device step leaderboard and an MQTT battery filter.

![Session replay with a simulated threshold and a signal gap](docs/readme/replay.png)

## Integrations

| Goal | Starting point |
| --- | --- |
| Collect from multiple BLE sensors | [Gateway](edge/collector.py) with characteristic detection, independent reconnects and a persistent SQLite queue. Copy [gateway.json](examples/gateway.json), edit the addresses and run `python edge/collector.py --config sensors.json` with `INGEST_KEY` set. |
| Send phone data on demand | [Android and iOS companion apps](companion) read permitted samples from Health Connect and HealthKit. |
| Build a client | [Python and TypeScript SDKs](sdk), REST, read-only replay and WebSockets. |
| Manage groups | Assign group and person aliases on each card. Create revocable live viewer keys under **Automações**. |
| Integrate external systems | Configure [MQTT](docs/integration.md#mqtt) for readings and alerts, or signed webhooks for alert transitions. |
| Add device support | Install a trusted [parser plugin](examples/demo_band.py) in `plugins/` and restart. Check the packet lab before sending real data. |

The Pages build is an isolated browser demo. Hardware, persistent storage, authentication and external delivery require a local installation.

## Run with Docker

Install Git, Docker with Compose, OpenSSL and a POSIX shell. Run the following commands.

```sh
git clone https://github.com/IgorRRamalho/VitalSync.git
cd VitalSync
./vitalsync up
./vitalsync key
```

Open [localhost:3082](http://localhost:3082) and paste the key. The launcher generates two separate keys in `.env`. Keep the admin key private. Trusted collectors use `./vitalsync ingest-key`. Run `./vitalsync down` to stop the service. The SQLite database remains in a Docker volume.

## First reading

```sh
curl -fsS http://localhost:3082/api/v1/telemetry/ble \
  -H "Authorization: Bearer $(./vitalsync ingest-key)" \
  -H 'Content-Type: application/json' \
  -d '{"device_id":"sensor-04","protocol":"gatt","characteristic":"2a37","hex":"00 B2"}'
```

The first byte selects an 8-bit value. B2 is 178 bpm. Open **sensor-04** and click **Reconhecer** to acknowledge the alert. Send `00 50` instead for 80 bpm. The alert closes. Check **Alertas** for the event log and **Histórico** to export the current page as CSV. These requests also trigger any configured webhook.

## Connect a sensor

Open **Conectar dispositivo → Bluetooth**, choose a unique ID and click **Parear**. Select a device advertising the Heart Rate service. Keep the tab open. This requires a compatible [Web Bluetooth browser](https://developer.mozilla.org/en-US/docs/Web/API/Bluetooth/requestDevice) on localhost or HTTPS.

For continuous collection, use Python 3.11 on a Bluetooth host. After scanning, paste the device address or macOS peripheral UUID when the shell waits for input.

```sh
python3 -m venv .venv
. .venv/bin/activate
pip install -r edge/requirements.txt
python edge/collector.py --scan
read -r ADDRESS
python edge/collector.py --address "$ADDRESS" --inspect
export INGEST_KEY="$(./vitalsync ingest-key)"
python edge/collector.py --address "$ADDRESS" --device sensor-01 --protocol gatt
```

Use `--url` to select a remote hub. The gateway queues unsent frames in `~/.vitalsync/gateway.sqlite` across restarts. Each configured sensor reconnects independently. Monitor disk space and keep the queue private.

## Protocols

| Protocol | Input | Fields |
| --- | --- | --- |
| BLE GATT | Heart Rate 180D/2A37 and Battery 180F/2A19 | 8 or 16-bit BPM, battery |
| HPlus | Current Stats 33, pass the full UUID to `--hplus-notify` | BPM, steps, battery |
| ID115 | IDO/VeryFit 02 A0 and 02 05 on 0AF7, optional `--ido-poll` | Last known BPM, steps, battery |
| Mi Band | Mi Band 4 variant, UUIDs 06 and 07 plus exposed GATT | Battery, steps, available BPM |
| Health Connect | Flat readings or heart rate sample batches | BPM, SpO₂, steps, battery |
| Apple Health, Open Wearables, REST | Client-normalized JSON | Supplied metrics |

Support refers to [specific payloads](docs/integration.md#valores-ble) and [test vectors](api/tests/test_hub.py). Firmware and pairing requirements vary. The collectors rely on accessible characteristics. Some models require vendor pairing or activation. The mobile apps use the phone's authorized health store. Testing used synthetic packets and local integrations. Physical compatibility needs verification on your hardware.

## Integration

The BLE parser and REST adapter feed one [FastAPI service](api/main.py). It validates and stores events in SQLite, evaluates rules and publishes snapshots to the Next.js dashboard over WebSocket. Each field keeps its own timestamp. Missing measurements appear as dashes. The three rings show the fraction of registered devices with recent signal, heart rate and oxygen samples.

An authorized app reads the source and maps the metrics. Example request with illustrative values follows.

```sh
curl -fsS http://localhost:3082/api/v1/telemetry/health-connect \
  -H "Authorization: Bearer $(./vitalsync ingest-key)" \
  -H 'Content-Type: application/json' \
  -d '{"device_id":"app-05","protocol":"health-connect","hr_bpm":76,"spo2":98,"steps":2418,"battery":82}'
```

Send at least one metric. Valid mobile sources are `health-connect`, `apple-health`, `open-wearables` and `rest`. Include a timezone-aware ISO timestamp to preserve acquisition time. Batches support up to 500 heart rate samples using `time` and `beatsPerMinute`. Use the [interactive API](http://localhost:3082/docs) for request schemas.

The admin endpoints include `GET /api/v1/snapshot`, `GET /api/v1/history`, `GET /api/v1/alerts` and `PUT /api/v1/rules`. For live snapshots connect to `/api/v1/ws` and send `{"token":"YOUR_ADMIN_KEY"}` within five seconds. For inbound BLE frames use `/api/v1/ws/ble` with the ingest key. Wait for `{"ready":true}` before sending the first packet.

Default rules trigger above 165 bpm, at or below 15% battery or after 300 seconds without data. An optional rule checks whether recent step counts have stopped changing. Acknowledging an alert records review. Missing readings move an open alert to stale or offline. The same alert resumes or closes when fresh measurements arrive.

Set `WEBHOOK_URL` and optionally `WEBHOOK_SECRET` in [the environment file](.env.example) and run `./vitalsync up` again. The hub queues alert transitions, including stale, offline, resumed and cancelled events and attempts delivery up to six times. Deduplicate by `X-VitalSync-Delivery`. When configured, `X-VitalSync-Signature` contains `sha256=` followed by a hex HMAC-SHA256 over the raw request body.

> [!IMPORTANT]
> This single-process service uses shared credentials within one trusted team. Restrict network access, protect the database and backups, and use pseudonymous IDs. For remote use, add an HTTPS reverse proxy with WebSocket support and access controls. Retention defaults to 30 days. The hub does not diagnose medical conditions or detect falls or fatigue. Never rely on it as the sole emergency or safety mechanism.

## Contribute

Use Python 3.11 and Node.js 24 at the repository root.

```sh
python3 -m venv .venv
. .venv/bin/activate
pip install -r requirements-dev.txt
python -m pytest -q
ruff check api edge
ruff format --check api edge
cd web
npm ci
npm run build
npm run check
```

New [adapters](api/adapters.py) should document the firmware, byte offsets and sanitized sample frames. Include negative tests for truncated and malformed values. See [CI](.github/workflows/ci.yml).

## License and acknowledgments

Released under the [MIT license](LICENSE). [Freeyourgadget/Gadgetbridge](https://codeberg.org/Freeyourgadget/Gadgetbridge) inspired the protocol layer and [the-momentum/open-wearables](https://github.com/the-momentum/open-wearables) inspired the unified API. See [protocol references and operating details in Portuguese](docs/integration.md).
