# VitalSync Companion

Dois clientes nativos com o mesmo contrato de envio. A sincronização começa ao tocar em **Autorizar e enviar**. O app lê as amostras autorizadas de frequência e SpO₂ dos últimos 60 minutos e o total de passos do dia local, se disponível. O total recebe o horário da consulta. A origem é `apple-health` no iOS e `health-connect` no Android. O app usa a fonte agregada do telefone, que pode incluir mais de um wearable.

## Primeiro envio

1. Instale o hub e disponibilize-o para o telefone por HTTPS com certificado confiável. Use um servidor sob seu controle. `localhost` no telefone aponta para o próprio telefone.
2. Configure o app da pulseira para gravar no Apple Saúde ou no Health Connect. Verifique se existem amostras no período.
3. Informe a URL base, um ID exclusivo sem dados pessoais e a saída de `./vitalsync ingest-key`. A chave fica na memória do app e permite envio para qualquer ID da instalação. Use em aparelhos de confiança.
4. Toque em **Autorizar e enviar** e selecione as permissões. A tela indica o total enviado e quantas leituras eram novas. Revogue a leitura nos ajustes de saúde do sistema quando desejar. O administrador pode excluir o dispositivo e suas medições no painel.

O app envia os registros em ordem temporal por `POST /api/v1/telemetry/batch`, em lotes de até 500. Em caso de falha, repita o envio. Amostras idênticas com o mesmo horário são deduplicadas. A janela é móvel, portanto uma amostra com mais de uma hora pode sair do próximo envio. Use o gateway BLE para coleta contínua com fila offline. O alerta de silêncio também se aplica aos IDs móveis depois que houver uma medição recente.

## Android 14 ou posterior

O projeto em [android](android) usa a API de plataforma do [Health Connect](https://developer.android.com/health-and-fitness/health-connect/get-started). Abra a pasta no Android Studio com SDK 36 e JDK 17 ou 21. Com o SDK configurado, também é possível usar o terminal.

```sh
cd companion/android
./gradlew assembleDebug
adb install -r app/build/outputs/apk/debug/app-debug.apk
```

## iOS 17 ou posterior

O projeto em [ios](ios) usa SwiftUI e [HealthKit](https://developer.apple.com/documentation/healthkit/authorizing-access-to-health-data). Em um Mac com Xcode e [XcodeGen](https://github.com/yonaskolb/XcodeGen), execute os comandos a partir da raiz.

```sh
cd companion/ios
xcodegen generate
open VitalSync.xcodeproj
```

Em **Signing & Capabilities**, selecione seu time, escolha um Bundle ID próprio e confirme a capacidade HealthKit. Para verificar a compilação sem assinatura, use `xcodebuild -project VitalSync.xcodeproj -scheme VitalSync -destination 'generic/platform=iOS Simulator' CODE_SIGNING_ALLOWED=NO build`.

As compilações de desenvolvimento foram verificadas. A leitura de amostras reais e o fluxo de permissões precisam ser validados em aparelhos físicos. Não há publicação nas lojas.
