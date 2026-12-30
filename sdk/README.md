# Clientes Python e TypeScript

Os clientes vivem no repositório. Informe a URL base do servidor e a chave apropriada a cada instância. Use um backend de confiança para guardar chaves. A chave de leitura de um observador permite apenas `snapshot()` no SDK.

## Python 3.11+

Instale com `python -m pip install ./sdk/python` na raiz do projeto. O contexto fecha o cliente HTTP ao terminar.

```python
import os
from vitalsync_client import VitalSync

url = os.environ.get("VITALSYNC_URL", "http://localhost:3082")
with VitalSync(url, os.environ["INGEST_KEY"]) as source:
    print(source.send("bike-1", hr_bpm=85, battery=92))
    print(source.ble("strap-1", "gatt", "2a37", "00 4E"))

with VitalSync(url, os.environ["API_KEY"]) as hub:
    for row in hub.history("bike-1"):
        print(row["timestamp"], row["hr_bpm"])
```

## TypeScript

Importe [index.ts](typescript/index.ts) em um projeto com `fetch` e `AbortSignal.timeout`. O exemplo usa Node.js 24 a partir da raiz do repositório.

```ts
import { VitalSync } from "./sdk/typescript/index.ts";

const url = process.env.VITALSYNC_URL ?? "http://localhost:3082";
const source = new VitalSync(url, process.env.INGEST_KEY!);
await source.send({ device_id: "bike-2", hr_bpm: 85 });
const hub = new VitalSync(url, process.env.API_KEY!);
for await (const row of hub.history("bike-2")) console.log(row.timestamp, row.hr_bpm);
```

## Operações

| Método | Uso |
| --- | --- |
| `send`, `ble` | Enviar uma leitura ou o valor de uma característica Bluetooth. |
| `batch(records)` | Enviar de 1 a 500 leituras. Especifique `protocol` para cada registro. |
| `snapshot()` | Consultar o estado atual. |
| `history`, `alerts` | Iterar pelas páginas com filtro opcional por ID. |
| `session(start, end, device)` | Rever um intervalo em segundos Unix. O ID é opcional. |
| `acknowledge(id)` | Reconhecer um alerta com a chave administrativa. |

Os scripts [check.py](check.py) e [check.mjs](check.mjs) gravam dados fictícios e reconhecem alertas. O CI executa ambos em um servidor descartável.
