import HealthKit
import SwiftUI

@main
struct VitalSyncApp: App {
  var body: some Scene { WindowGroup { Companion() } }
}

private let lime = Color(red: 0.86, green: 0.98, blue: 0.28)
private struct Reading: Encodable {
  let device_id: String
  let protocolName = "apple-health"
  let timestamp: Double
  var hr_bpm: Int?
  var spo2: Double?
  var steps: Int?

  enum CodingKeys: String, CodingKey {
    case device_id, timestamp, hr_bpm, spo2, steps
    case protocolName = "protocol"
  }
}

private struct Companion: View {
  @State private var host = ""
  @State private var sensor = "iphone-01"
  @State private var key = ""
  @State private var busy = false
  @State private var status = ""
  private let health = HKHealthStore()

  var body: some View {
    NavigationStack {
      Form {
        Section {
          Label("VitalSync", systemImage: "waveform.path.ecg")
            .foregroundStyle(lime).font(.largeTitle.bold())
          Text(
            "Compartilhe as amostras de frequência e SpO₂ da última hora e o total de passos de hoje com seu servidor."
          )
        }
        Section("Seu servidor") {
          TextField("https://servidor", text: $host).keyboardType(.URL)
          TextField("ID do dispositivo", text: $sensor)
          SecureField("Chave de envio", text: $key)
        }.textInputAutocapitalization(.never).autocorrectionDisabled().disabled(busy)
        Section {
          Button {
            Task { await sync() }
          } label: {
            Label(
              busy ? "Sincronizando…" : "Autorizar e enviar",
              systemImage: "arrow.triangle.2.circlepath")
          }.disabled(busy || key.isEmpty)
          if busy { ProgressView() }
          if !status.isEmpty { Text(status).font(.callout) }
        } footer: {
          Text(
            "Somente os dados autorizados são enviados. A chave fica em memória. Use um identificador sem dados pessoais."
          )
        }
      }
    }.preferredColorScheme(.dark).tint(lime)
  }

  @MainActor
  private func sync() async {
    guard !busy else { return }
    guard let url = URL(string: host), url.scheme == "https", url.host != nil,
      url.user == nil, url.password == nil, url.fragment == nil, url.query == nil,
      sensor.range(of: #"^[A-Za-z0-9][A-Za-z0-9_.:-]{0,63}$"#, options: .regularExpression) != nil
    else {
      status = "Confira o endereço HTTPS e o ID."
      return
    }
    guard HKHealthStore.isHealthDataAvailable() else {
      status = "Saúde indisponível."
      return
    }
    busy = true
    defer { busy = false }
    status = "Lendo Apple Saúde…"
    let heart = HKQuantityType(.heartRate)
    let oxygen = HKQuantityType(.oxygenSaturation)
    let steps = HKQuantityType(.stepCount)
    do {
      try await health.requestAuthorization(toShare: [], read: [heart, oxygen, steps])
      let now = Date()
      let period = HKQuery.predicateForSamples(
        withStart: now.addingTimeInterval(-3600), end: now, options: .strictStartDate)
      var records: [Reading] = []
      for kind in [heart, oxygen] {
        let query = HKSampleQueryDescriptor(
          predicates: [.quantitySample(type: kind, predicate: period)], sortDescriptors: [])
        for sample in try await query.result(for: health) {
          var record = Reading(device_id: sensor, timestamp: sample.startDate.timeIntervalSince1970)
          if kind == heart {
            let bpm = Int(
              sample.quantity.doubleValue(for: HKUnit.count().unitDivided(by: .minute())).rounded())
            guard (1...300).contains(bpm) else { continue }
            record.hr_bpm = bpm
          } else {
            let pct = sample.quantity.doubleValue(for: .percent()) * 100
            guard pct > 0 && pct <= 100 else { continue }
            record.spo2 = pct
          }
          records.append(record)
        }
      }
      let day = HKQuery.predicateForSamples(
        withStart: Calendar.current.startOfDay(for: now), end: now, options: .strictStartDate)
      let total = HKStatisticsQueryDescriptor(
        predicate: .quantitySample(type: steps, predicate: day), options: .cumulativeSum)
      if let count = try await total.result(for: health)?.sumQuantity()?.doubleValue(for: .count())
      {
        records.append(
          Reading(device_id: sensor, timestamp: now.timeIntervalSince1970, steps: Int(count)))
      }
      guard !records.isEmpty else {
        status = "Sem amostras disponíveis. Confira as permissões no app Saúde."
        return
      }
      records.sort { $0.timestamp < $1.timestamp }
      let session = URLSession(
        configuration: .ephemeral, delegate: NoRedirect(), delegateQueue: nil)
      defer { session.finishTasksAndInvalidate() }
      var inserted = 0
      for start in stride(from: 0, to: records.count, by: 500) {
        var request = URLRequest(url: url.appending(path: "api/v1/telemetry/batch"))
        request.httpMethod = "POST"
        request.setValue("Bearer " + key, forHTTPHeaderField: "Authorization")
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        let chunk = Array(records[start..<min(start + 500, records.count)])
        request.httpBody = try JSONEncoder().encode(["records": chunk])
        let (raw, response) = try await session.data(for: request)
        guard let http = response as? HTTPURLResponse, http.statusCode == 200,
          let result = try JSONSerialization.jsonObject(with: raw) as? [String: Any],
          let saved = result["inserted"] as? Int
        else {
          status = "Envio interrompido. Confira o servidor e a chave de envio."
          return
        }
        inserted += saved
      }
      status = "\(records.count) leituras enviadas · \(inserted) novas"
    } catch {
      status =
        "Sincronização interrompida. Confira permissões e conexão. Você pode repetir o envio."
    }
  }
}

private final class NoRedirect: NSObject, URLSessionTaskDelegate {
  func urlSession(
    _ session: URLSession, task: URLSessionTask,
    willPerformHTTPRedirection response: HTTPURLResponse, newRequest request: URLRequest,
    completionHandler: @escaping @Sendable (URLRequest?) -> Void
  ) {
    completionHandler(nil)
  }
}
