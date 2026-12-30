# Integração e operação

O hub é um serviço de instância única. A API e o painel estático Next.js compartilham a mesma origem. A configuração padrão expõe apenas a porta local 3082. A interface está em português.

## Chaves e armazenamento

| Variável | Uso |
| --- | --- |
| `API_KEY` | Acesso completo. Use `./vitalsync key` no servidor para entrar no painel. |
| `INGEST_KEY` | Acesso somente aos dois POSTs de telemetria e ao WebSocket de ingestão. Use `./vitalsync ingest-key`. |
| `PORT` | Porta no host. O contêiner escuta na 8000. |
| `RETENTION_DAYS` | Janela de retenção em dias, padrão 30. A limpeza ocorre na inicialização e a cada hora. |
| `WEBHOOK_URL` | Destino HTTP(S) de eventos. Vazio desabilita entregas novas. |
| `WEBHOOK_SECRET` | Segredo opcional para assinatura HMAC do corpo. Use outro valor além das duas chaves de acesso. |

`./vitalsync up` cria o arquivo local `.env` na primeira execução. Para gerenciar o arquivo à mão, parta de [.env.example](../.env.example) e use dois valores independentes de `openssl rand -hex 32`. Rode `docker compose up -d --build --wait` após mudanças. A rotação exige atualizar os clientes.

As credenciais são compartilhadas por instalação. A chave de envio pode gravar dados de qualquer identificador. Mantenha-a num coletor ou backend de confiança. O painel usa sessionStorage e remove a chave ao sair. Para acesso remoto, configure um proxy com HTTPS, encaminhamento de WebSocket em `/api/v1/ws` e `/api/v1/ws/ble`, limite de corpo e controle de acesso. Evite dados pessoais em identificadores, nomes, logs ou screenshots. Restrinja o banco e os backups a usuários autorizados. O volume SQLite não oferece criptografia própria. Não exponha o hub diretamente à internet.

Leituras e estados ficam em `/data/vitalsync.db` no volume `telemetry`. Para um backup consistente, pause os envios, execute `docker compose stop hub`, copie a pasta inteira com `docker compose cp hub:/data ./backup-vitalsync` e use `docker compose start hub`. Preserve o volume ao parar com `./vitalsync down`. Use um processo Uvicorn, sem réplicas, para preservar o barramento em memória e um despachante de webhooks.

## Coletor no host

O rádio Bluetooth fica no computador próximo ao sensor. Instale Python 3.11 e libere o acesso ao Bluetooth para o terminal no sistema operacional. No Linux, use BlueZ em execução. No macOS, o endereço descoberto pode ser um UUID do periférico.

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

Após o scan, cole o endereço na entrada de `read`. Para outro host, forneça a chave de envio ao processo e passe `--url https://seu-dominio`. Pare com Ctrl+C. O coletor tenta reconectar após cinco segundos. O buffer em memória mantém até 300 quadros pendentes e descarta o mais antigo se lotar. Para vários sensores, rode um processo por identificador.

Se não houver leitura, confira quais características o firmware expõe, se a medição está ativa e se outro aplicativo ocupa a conexão. Inicie o pareamento oficial quando o dispositivo exigir. O coletor não realiza autenticação proprietária e não desbloqueia serviços restritos.

## Valores BLE

Use o valor da característica, sem cabeçalho ATT, na forma de hexadecimal com ou sem espaços. Deslocamentos começam em zero. Inteiros de múltiplos bytes são little-endian. Todos os adaptadores abaixo também aceitam os dois valores GATT padrão.

| Protocolo e característica | Interpretação |
| --- | --- |
| `gatt` · `2a37`, serviço `180d` | Flags no byte 0. Bit 0 seleciona 8 ou 16 bits de BPM a partir do byte 1. Verifica contato, tamanho da energia opcional e intervalos RR. Armazena apenas BPM. |
| `gatt` · `2a19`, serviço `180f` | Um byte de bateria entre 0 e 100. |
| `hplus` · `current_stats` | Quadro 33 de pelo menos 14 bytes. Passos em 1–2, bateria em 9, BPM em 11. Use `--protocol hplus --hplus-notify` seguido do UUID completo que notifica Current Stats. Alguns modelos exigem ativar medição contínua. |
| `id115` · `0af7` | Variante IDO/VeryFit. Resposta 02 A0 de pelo menos 19 bytes, passos em 2–5, última frequência conhecida em 18. Resposta 02 05, bateria em 6. Com `--protocol id115 --ido-poll` o coletor solicita as duas leituras pela 0AF6 a cada 10 s. Use essa opção apenas em firmware compatível. |
| `mi-band` · `00000006-0000-3512-2118-0009af100700` | Variante Mi Band 4. Bateria no byte 1. |
| `mi-band` · `00000007-0000-3512-2118-0009af100700` | Passos nos bytes 1–2. A frequência usa 2A37 quando disponível. Use `--protocol mi-band`. |

Em HPlus e IDO os valores de frequência 0 e 255 são ignorados. Verifique os [vetores de teste](../api/tests/test_hub.py) e a [interface de adaptadores](../api/adapters.py). O recebimento de um valor repetido no protocolo IDO não comprova uma medição nova do sensor.

Referências de formato incluem [Bluetooth SIG HRS](https://www.bluetooth.com/wp-content/uploads/Files/Specification/HTML/HRS_v1.0/out/en/index-en.html), [Assigned Numbers](https://www.bluetooth.com/wp-content/uploads/Files/Specification/HTML/Assigned_Numbers/out/en/index-en.html), [HPlus no Gadgetbridge](https://gadgetbridge.org/internals/specifics/hplus-protocol/), [IDO/VeryFit na variante Toobur](https://github.com/d3nd3/gadgetbridge-veryfit/blob/master/app/src/main/java/nodomain/freeyourgadget/gadgetbridge/service/devices/toobur/TooburSupport.java) e [Mi Band 4](https://github.com/satcar77/miband4/blob/master/miband.py).

## Contrato HTTP

Envie `Authorization: Bearer` seguido de espaço e chave. Os POSTs usam `Content-Type: application/json`. A documentação interativa está em [/docs](http://localhost:3082/docs). O esquema JSON fica em [/openapi.json](http://localhost:3082/openapi.json).

| Método e caminho sob `/api/v1` | Operação |
| --- | --- |
| `POST /telemetry/ble` | `device_id`, `protocol`, `characteristic`, `hex` e `timestamp` opcional. |
| `POST /telemetry/health-connect` | Leitura normalizada ou lote de frequência. |
| `GET /snapshot` | Dispositivos, última leitura de cada métrica, horários, últimas 40 frequências, alertas ativos e regras. |
| `GET /history` e `GET /alerts` | Filtros opcionais `device_id`, `limit` de 1 a 500, `offset`. Envie de volta `through` da primeira página para excluir novas inserções da paginação. |
| `POST /alerts/{id}/ack` | Registra a ciência do alerta. HTTP 409 se já foi reconhecido ou encerrado. |
| `PUT /rules` | Substitui as quatro regras e reavalia os dispositivos. Valores omitidos voltam ao padrão. |
| `PUT /devices/{id}` | Atualiza o apelido com `{"name":"Pulseira 01"}`. |
| `DELETE /devices/{id}` | Remove dispositivo, leituras, alertas e fila relacionada. Interrompa o coletor antes. Entregas externas já feitas permanecem no destino. |
| `POST /webhooks/retry` | Recoloca todas as entregas com falha na fila. |

Os identificadores devem ter de 1 a 64 caracteres ASCII. Comece com letra ou número e use também ponto, sublinhado, dois-pontos ou hífen. A leitura aceita uma ou mais métricas. BPM inteiro de 1 a 300, SpO₂ percentual maior que 0 até 100, bateria inteira de 0 a 100 e passos acumulados de 0 a 4294967295. Use uma origem por ID. Cada pacote é armazenado individualmente. Somente campos presentes substituem valores anteriores no painel.

### Aplicativos e agregadores

O aplicativo autorizado lê a origem e adapta os campos. Para [HeartRateRecord.Sample](https://developer.android.com/reference/kotlin/androidx/health/connect/client/records/HeartRateRecord.Sample), envie até 500 pares de horário e frequência. Este exemplo usa o relógio atual do host.

```sh
curl -fsS http://localhost:3082/api/v1/telemetry/health-connect \
  -H "Authorization: Bearer $(./vitalsync ingest-key)" \
  -H 'Content-Type: application/json' \
  -d "{\"device_id\":\"app-01\",\"samples\":[{\"time\":\"$(date -u +%FT%TZ)\",\"beatsPerMinute\":74}]}"
```

Para uma leitura plana, use o campo `protocol` com `health-connect` (padrão), `apple-health`, `open-wearables` ou `rest`. Envie `timestamp` em ISO 8601 com fuso ou segundos Unix. Se omitido, vale o horário do servidor. As respostas de ingestão trazem `inserted` e `latest`, a última leitura recebida no pedido com data em ISO. As consultas e eventos usam segundos Unix. Datas mais de 30 segundos à frente ou fora da retenção retornam 422. Eventos idênticos com o mesmo horário são deduplicados. Importações antigas ficam no histórico e não substituem métricas mais recentes. O monitoramento de silêncio começa com a primeira leitura dentro da janela de sinal.

### WebSockets

Use `ws://localhost:3082/api/v1/ws` para o painel ou `/api/v1/ws/ble` para enviar pacotes. Em HTTPS use `wss`. Nos primeiros cinco segundos envie um frame JSON com `{"token":"CHAVE"}`. Chave inválida encerra a conexão com código 4401. O canal do painel requer a chave completa e envia o mesmo objeto de `/snapshot` no início, em atualizações agrupadas e a cada 15 segundos. No canal BLE, aguarde `{"ready":true}`, depois envie um objeto BLE por mensagem e aguarde a resposta individual.

### Regras e webhook

```json
{"hr_limit":165,"battery_limit":15,"silence_seconds":300,"stationary_minutes":0}
```

Abertura por BPM acima do limite, bateria igual ou inferior ao limite, ausência de pacotes pelo intervalo configurado ou contador de passos sem alteração. A quarta regra exige amostras recentes de passos e fica desligada com zero. O motor avalia novos pacotes e verifica o tempo a cada dois segundos. O fim de uma condição ou a perda de atualidade da métrica encerra o alerta. Encerramento por dados vencidos não confirma recuperação. O painel usa a última bateria e a última contagem de passos conhecidas. Abra o cartão para ver o horário de cada medida.

Com `WEBHOOK_URL` definido, o hub grava uma entrega por transição junto com o alerta. O corpo contém `event` (`alert.opened` ou `alert.resolved`) e `alert` com ID, dispositivo, tipo, valor de abertura, limite e horários. O receptor deve tratar `X-VitalSync-Delivery` como chave de deduplicação por instalação e responder 2xx. Com segredo, valide `X-VitalSync-Signature` como prefixo `sha256=` seguido do HMAC-SHA256 hexadecimal do corpo bruto. Redirecionamentos não são seguidos. Há seis tentativas com pausas de 2, 4, 8, 16 e 32 segundos. As entregas persistem entre reinícios. Verifique a fila antes de trocar o destino, pois eventos pendentes seguem para a URL configurada na próxima inicialização.

## Demo estática

O fluxo de GitHub Pages publica apenas o conteúdo de `web/out`. Nesse build, `NEXT_PUBLIC_PREVIEW=1` liga o módulo `web/app/preview.ts`. Ele gera leituras e avalia limites de frequência e bateria na memória da aba. A demonstração oferece exemplos de campo, clínica e academia. Trocar de cenário ou recarregar descarta as alterações. Não há chamadas à API, chave de acesso, Bluetooth ou envio de webhooks na demo.

Para testar o modo estático na raiz de um servidor local, rode `cd web && npm ci && NEXT_PUBLIC_PREVIEW=1 npm run build && python3 -m http.server 9000 -d out`. Abra http://localhost:9000. A instalação Docker usa o build normal, com autenticação e dados do hub.
