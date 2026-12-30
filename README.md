<p align="center"><img width="100%" src="docs/readme/vitalsync.svg" alt="VitalSync"></p>

<h1 align="center">Um servidor para conectar wearables de diferentes marcas</h1>

<p align="center">
  O <strong>VitalSync</strong> reúne batimentos, oxigenação, passos e bateria no seu servidor.<br>
  Conecte várias pulseiras por Bluetooth, sincronize o celular e distribua os dados por API, WebSocket, webhook ou MQTT.
</p>

<p align="center">
  <a href="https://igorrramalho.github.io/VitalSync/"><strong>Abrir demo interativa ↗</strong></a><br>
  Simule uma perda de sinal, reproduza uma sessão e decodifique um pacote BLE. A demo usa dados fictícios e reinicia ao recarregar.
</p>

<p align="center">
  <a href="#rodar-com-docker"><img src="docs/readme/docker.svg" alt="Docker Compose"></a>
  <a href="#conectar-uma-pulseira"><img src="docs/readme/ble.svg" alt="Bluetooth LE"></a>
  <a href="docs/integration.md"><img src="docs/readme/api.svg" alt="REST e WebSocket"></a>
  <a href="LICENSE"><img src="docs/readme/mit.svg" alt="Licença MIT"></a>
</p>

<p align="center">
  <a href="companion">Android e iOS</a> ·
  <a href="sdk">SDKs</a> ·
  <a href="#primeira-leitura">Primeira leitura</a> ·
  <a href="#protocolos">Protocolos</a> ·
  <a href="#como-funciona">Arquitetura</a> ·
  <a href="docs/integration.md">Guia da API</a> ·
  <a href="#contribuir">Contribuir</a> ·
  <a href="README.en.md"><strong>English</strong></a>
</p>

![Painel do VitalSync com seis fontes e uma leitura de 178 bpm acima do limite](docs/readme/dashboard.png)

A **Pulseira 04** registrou 178 bpm. O limite está em 165 bpm. O cartão destaca o valor e o histórico registra o horário. A captura usa os dados fictícios da demo. Uma instalação nova começa vazia.

<details>
<summary>Ver o painel no tema claro</summary>

![Painel no tema claro com frequência, passos e bateria](docs/readme/light.png)

</details>

## Explore a demo

Abra [Pulseiras](https://igorrramalho.github.io/VitalSync/#pulseiras) e selecione uma leitura para ver a origem dos dados. Arraste sobre o relógio ou use as setas para girar o modelo. As outras abas mostram o que um aplicativo pode fazer com as mesmas leituras.

| Exemplo | Experimente |
| --- | --- |
| [Academia](https://igorrramalho.github.io/VitalSync/#academia) | Simule um sprint e abra a curva de 178 bpm no painel do treinador. |
| [Benefícios](https://igorrramalho.github.io/VitalSync/#beneficios) | Escolha uma pulseira, complete 10 mil passos e procure a leitura no Histórico. |
| [Campo](https://igorrramalho.github.io/VitalSync/#campo) | Pause o sinal, aguarde o limite e restaure a conexão para encerrar o alerta. |

O GitHub Pages simula essas ações no navegador. O cupom e o chamado ilustram integrações externas. Para conectar aparelhos e receber eventos em outro sistema, [instale o servidor](#rodar-com-docker).

1. Clique em **Simular 178 bpm** e escolha **Pausar batimentos**. A Pulseira 04 continua enviando a bateria. Em cerca de dez segundos o alerta indica **Sem leitura recente**. Escolha **Pausar tudo** para simular a desconexão e **Sinal completo** para retomar os dados.
2. Em **Replay**, clique no evento de frequência alta para ampliar a curva da Pulseira 04. Em **Testar limite**, arraste de 150 até 178 bpm. A simulação conta os trechos estritamente acima do limite, separa as lacunas e permite pular para cada ocorrência. Nenhuma regra é alterada e nenhum alerta é enviado.
3. Em **Automações**, combine frequência acima de 150 bpm e bateria abaixo de 70% por cinco segundos para a Equipe B. Simule outro pico para disparar a regra.
4. Em **Laboratório**, veja como o pacote Bluetooth `00 B2` vira `{"hr_bpm":178}`. Abra a explicação dos bits ou selecione `00 4E` e clique em **Decodificar**. O resultado muda para 78 bpm. Copie o JSON para testar seu aplicativo sem gravar uma leitura no hub.
5. Abra **Como integrar** na visão geral. Compare um painel de treino via WebSocket, um alerta entregue por webhook, um ranking de passos entre marcas pela API e um filtro de telemetria via MQTT.

![Replay da Pulseira 04 com um teste de limite e uma lacuna de sinal](docs/readme/replay.png)

## Escolha como integrar

| Objetivo | Comece por aqui |
| --- | --- |
| Coletar de várias pulseiras no mesmo computador | [Gateway BLE](docs/integration.md#coletor-no-host) com identificação por característica, reconexão independente e fila SQLite offline |
| Trazer dados do celular | [Apps Android e iOS](companion) para sincronizar manualmente Health Connect e HealthKit com permissão |
| Criar um painel ou integrar outro sistema | [SDKs Python e TypeScript](sdk), [API HTTP e WebSocket](docs/integration.md#contrato-http) |
| Organizar equipes | Grupo e pessoa por dispositivo, [acesso revogável de leitura ao vivo](docs/integration.md#grupos-e-automações) e avisos no navegador |
| Distribuir alertas e leituras | [MQTT](docs/integration.md#mqtt), webhooks assinados e regras com duração por dispositivo ou grupo |
| Adicionar um modelo | [Plugins locais](docs/integration.md#plugins-e-laboratório), catálogo de formatos e teste de pacotes |

<details>
<summary>Ver o laboratório Bluetooth</summary>

![Decodificação de um valor GATT e catálogo de drivers](docs/readme/lab.png)

</details>

A demo no GitHub Pages executa tudo na aba. Para usar Bluetooth, credenciais, armazenamento persistente e integrações externas, rode o servidor.

## Rodar com Docker

Você precisa de Git, Docker com Compose, OpenSSL e um terminal com `sh`. No Windows, use um ambiente compatível como WSL.

```sh
git clone https://github.com/IgorRRamalho/VitalSync.git
cd VitalSync
./vitalsync up
./vitalsync key
```

Abra [localhost:3082](http://localhost:3082) e entre com a chave exibida. O primeiro comando de inicialização cria o `.env` com duas chaves. Use a chave de acesso só no painel e na administração. Os coletores usam a chave de envio de `./vitalsync ingest-key`.

Para parar, rode `./vitalsync down`. O volume do Docker preserva os dados e as regras. Veja [configurações](.env.example) e [operação, retenção e backup](docs/integration.md#chaves-e-armazenamento).

## Primeira leitura

Com o painel aberto, rode o comando na pasta do projeto. O primeiro byte indica uma frequência de 8 bits. O segundo, `B2`, representa 178 em decimal.

```sh
curl -fsS http://localhost:3082/api/v1/telemetry/ble \
  -H "Authorization: Bearer $(./vitalsync ingest-key)" \
  -H 'Content-Type: application/json' \
  -d '{"device_id":"sensor-04","protocol":"gatt","characteristic":"2a37","hex":"00 B2"}'
```

1. Abra o cartão **sensor-04**. Clique em **Reconhecer** para registrar a revisão do alerta.
2. Repita o comando trocando `00 B2` por `00 50`. Com 80 bpm, o alerta é encerrado. Confira a sequência em **Alertas**.
3. Em **Histórico**, escolha o sensor e baixe a página em CSV. Para remover o exemplo, abra o cartão e use **Excluir dispositivo**.

Se houver um webhook configurado, essas leituras também acionam o destino.

### Enviar pelo aplicativo

Seu aplicativo ou coletor autorizado pode enviar somente as métricas disponíveis. Exemplo de envio pelo segundo caminho com dados ilustrativos.

```sh
curl -fsS http://localhost:3082/api/v1/telemetry/health-connect \
  -H "Authorization: Bearer $(./vitalsync ingest-key)" \
  -H 'Content-Type: application/json' \
  -d '{"device_id":"app-05","protocol":"health-connect","hr_bpm":76,"spo2":98,"steps":2418,"battery":82}'
```

O [contrato da API](docs/integration.md#contrato-http) também aceita lotes de frequência com `time` e `beatsPerMinute`. Os [clientes móveis](companion) pedem permissão e enviam as amostras disponíveis em lotes. O envio ocorre ao tocar no botão do aplicativo.

## Conectar uma pulseira

**Pelo navegador** · Abra **Conectar dispositivo → Bluetooth**, defina um identificador e clique em **Parear**. Selecione um sensor que anuncie o serviço de frequência cardíaca. Mantenha a aba aberta. Essa opção depende de [Web Bluetooth](https://developer.mozilla.org/en-US/docs/Web/API/Bluetooth/requestDevice) em localhost ou HTTPS.

**Pelo computador** · Para coleta contínua ou um formato específico, execute o [coletor Python](edge/collector.py) na máquina com Bluetooth. O [guia do coletor](docs/integration.md#coletor-no-host) explica como descobrir, inspecionar e acompanhar um sensor. O Docker pode ficar em outro servidor.

## Protocolos

| Origem | Formato aceito | Leituras |
| --- | --- | --- |
| BLE GATT | Serviços `180D` e `180F`, características `2A37` e `2A19` | BPM de 8 ou 16 bits e bateria |
| HPlus | Current Stats `33` | BPM, passos e bateria |
| ID115 compatível com IDO/VeryFit | Respostas `02 A0` e `02 05` | Último BPM conhecido, passos e bateria |
| Mi Band | Variante dos UUIDs 06 e 07 da Mi Band 4, mais GATT exposto | Bateria, passos e BPM quando disponível |
| Health Connect | Leitura normalizada ou lote de frequência | BPM, SpO₂, passos e bateria |
| Apple Health, Open Wearables, REST | JSON normalizado pelo cliente | As métricas enviadas |

O suporte corresponde aos [formatos documentados](docs/integration.md#valores-ble) e [testados por bytes](api/tests/test_hub.py). A disponibilidade muda com o firmware e o pareamento. Os drivers não fazem login proprietário. A validação desta versão usou pacotes de teste e integrações locais, sem ensaio físico de cada modelo.

## Como funciona

```mermaid
flowchart LR
    B[Sensores BLE] --> E[Gateway com fila offline ou navegador]
    E --> D[Adaptadores]
    A[App autorizado] --> R[API REST]
    D --> N[Leitura normalizada]
    R --> N
    N --> S[(SQLite)]
    N --> M[Regras]
    M --> W[WebSocket]
    W --> P[Painel Next.js]
    M --> Q[Fila de webhooks]
    Q --> H[Seu sistema]
    S --> R2[Replay]
    S --> MQTT[Broker MQTT]
```

O [hub FastAPI](api/main.py) mantém uma linha por leitura e a última medição de cada campo. Um pacote de bateria preserva o último pulso. Os anéis mostram quantos dispositivos cadastrados têm sinal recente, frequência recente e SpO₂ recente. Um traço indica falta de medição. O horário de cada valor fica nos detalhes do cartão.

Em **Regras de alerta**, ajuste os limites gerais. Em **Automações**, crie regras adicionais por grupo ou dispositivo. Os padrões são frequência acima de 165 bpm, bateria de até 15% e cinco minutos sem sinal. A regra de passos sem alteração é opcional. Os valores são exemplos de configuração. O VitalSync não diagnostica fadiga, quedas ou condições médicas. A falta de sinal pode significar perda de conexão.

**Um dado que venceu mantém o alerta aberto.** A ausência de uma métrica e a perda total de sinal têm estados distintos. Reconhecer registra a revisão. Uma nova medição dentro do limite permite encerrar o alerta.

Para receber eventos, configure `WEBHOOK_URL` e `WEBHOOK_SECRET` em `.env` e rode `./vitalsync up`. O [despachante](api/webhook.py) registra as entregas e tenta novamente se o destino falhar. Veja [assinatura, reenvio e comportamento dos alertas](docs/integration.md#regras-e-webhook).

> [!IMPORTANT]
> O hub foi projetado para uma equipe de confiança, com chave administrativa compartilhada. Use identificadores pseudônimos, mantenha o volume protegido e restrinja o acesso à rede. Revise permissões e retenção antes de usar dados de pessoas. Não dependa deste painel como único mecanismo de segurança ou atendimento de emergência.

## Contribuir

Com Python 3.11 e Node.js 24, rode na raiz do repositório.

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

Para desenvolver sem Docker, volte à raiz, exporte `API_KEY` e `INGEST_KEY` com valores distintos e rode `uvicorn api.main:app --reload --port 3082`. Recompile o painel após alterações em `web/app`. O FastAPI serve o conteúdo estático de `web/out`.

Para adicionar um formato, comece pelo [plugin de exemplo](examples/demo_band.py) e inclua testes com quadros válidos, incompletos e valores de fronteira. Informe o firmware e remova identificadores pessoais ou segredos de qualquer captura. Confira o [fluxo de CI](.github/workflows/ci.yml).

## Licença e créditos

[Licença MIT](LICENSE). O [Freeyourgadget/Gadgetbridge](https://codeberg.org/Freeyourgadget/Gadgetbridge) inspirou a organização por protocolos. O [the-momentum/open-wearables](https://github.com/the-momentum/open-wearables) inspirou a abordagem de API unificada. Os formatos e as referências técnicas estão no [guia de integração](docs/integration.md).
