import assert from "node:assert/strict";
import { chromium } from "playwright";
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM });
try {
  const page = await browser.newPage({
    viewport: { width: 1360, height: 1000 },
    locale: "pt-BR",
  });
  page.setDefaultTimeout(10000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("websocket", (s) => errors.push(s.url()));
  page.on("request", (r) => {
    if (r.url().includes("/api/")) errors.push(r.url());
  });
  page.on("response", (r) => {
    if (r.status() >= 400) errors.push(r.url());
  });
  const btn = (name) => page.getByRole("button", { name, exact: true });
  const tab = (name) =>
    page.locator("nav button").filter({ hasText: name }).click();
  const check = async (name) => {
    for (const width of [1360, 320, 390, 760, 940, 1190]) {
      await page.setViewportSize({ width, height: 1000 });
      await page.evaluate(() => document.fonts.ready);
      const size = await page.evaluate(() => document.body.scrollWidth);
      assert.equal(size, width, name + " overflows " + width + " " + size);
      if (process.env.SHOTS && [1360, 320].includes(width)) {
        await page.waitForTimeout(950);
        await page.screenshot({
          path: process.env.SHOTS + "/" + name + width + ".png",
          fullPage: true,
        });
      }
    }
    console.log(name, "responsive");
  };
  await page.goto(process.argv[2] || "http://127.0.0.1:18876/VitalSync/");
  await page.locator(".device").first().waitFor();
  assert.equal(await page.locator(".device").count(), 6);
  await check("dashboard");
  await btn("Como integrar").click();
  await btn("API REST").click();
  assert.equal(await page.locator(".route-sample b").count(), 3);
  await page.locator(".route-sample").getByText("Mi Band").waitFor();
  await btn("MQTT").click();
  assert.equal(await page.locator(".route-sample b").count(), 2);
  await page.getByText("vitalsync/+/readings").waitFor();
  await page.keyboard.press("Escape");
  await tab("Laboratório");
  await btn("Decodificar").click();
  await page.getByRole("status").filter({ hasText: "178" }).waitFor();
  const bits = () => page.locator(".bits").textContent();
  assert.equal(await bits(), "10110010");
  await page.locator(".bit-guide summary").click();
  await page.getByText("128 + 32 + 16 + 2 = 178 bpm").waitFor();
  await page.locator(".bit-guide summary").click();
  await check("lab");
  await btn("00 4E").click();
  assert.equal(await page.locator(".bits").count(), 0);
  await page.getByLabel("Valor hexadecimal").fill("00 4E");
  await btn("Decodificar").click();
  await page.getByRole("status").filter({ hasText: "78" }).waitFor();
  assert.equal(await bits(), "01001110");
  assert.equal(
    await page.locator(".payload code").textContent(),
    '{"hr_bpm":78}',
  );
  await page.getByLabel("Valor hexadecimal").fill("01 00 01");
  await btn("Decodificar").click();
  await page.getByRole("status").filter({ hasText: "256" }).waitFor();
  assert.equal(await page.locator(".bits").count(), 0);
  await page.getByLabel("Valor hexadecimal").fill("ZZ");
  await btn("Decodificar").click();
  await page.locator(".packet").getByRole("alert").waitFor();
  for (const name of ["HPlus", "ID115", "Mi Band 4"]) {
    await page.locator(".driver").filter({ hasText: name }).click();
    await btn("Decodificar").click();
    await page.locator(".payload code").filter({ hasText: "steps" }).waitFor();
  }
  await tab("Replay");
  await page.locator(".track").first().waitFor();
  assert.equal(await page.locator(".track").count(), 6);
  await btn("Reproduzir").click();
  await page.waitForTimeout(850);
  await btn("Pausar").click();
  await page.locator(".moments button").first().click();
  await page.locator(".focused .readout").filter({ hasText: "178" }).waitFor();
  await page.getByText("Alerta aberto", { exact: true }).waitFor();
  await check("replay");
  await btn("Testar limite").click();
  await page.getByText("1 trecho acima do limite").waitFor();
  const threshold = page.getByLabel("Limite simulado em bpm");
  await threshold.fill("178");
  await page.getByText("0 trechos acima do limite").waitFor();
  await threshold.fill("150");
  await page.getByText("1 trecho acima do limite").waitFor();
  await page.locator(".simulation button").click();
  await page.getByText("Alerta aberto", { exact: true }).waitFor();
  await btn("Ver todas as fontes").click();
  assert.equal(await page.locator(".track:visible").count(), 6);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await btn("Ampliar Pulseira 04").click();
  await page.getByLabel("Métrica do replay").selectOption("battery");
  await page.locator(".focused .readout").filter({ hasText: "64" }).waitFor();
  await btn("Filtros").click();
  await page.locator(".query select").first().selectOption("sensor-04");
  await btn("Carregar").click();
  assert.equal(await page.locator(".track").count(), 1);
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await tab("Automações");
  await page.getByLabel("Nome", { exact: true }).fill("Teste de corrida");
  await page.getByLabel("Aplicar a").selectOption("d:sensor-04");
  await btn("Adicionar condição").click();
  await page.getByLabel("Limite 2").fill("90");
  await check("rules");
  await btn("Criar automação").click();
  await page.getByText("Teste de corrida", { exact: true }).first().waitFor();
  await tab("Visão geral");
  await btn("Simular 178 bpm").click();
  await page.locator(".device.warning").first().click();
  await page
    .getByText(/Teste de corrida/)
    .first()
    .waitFor();
  await btn("Reconhecer").first().click();
  await page.keyboard.press("Escape");
  await page.getByLabel("Sinal da Pulseira 04").selectOption("stale");
  await page
    .locator(".device")
    .filter({ hasText: "Sem leitura recente" })
    .waitFor({ timeout: 16000 });
  await page.getByLabel("Sinal da Pulseira 04").selectOption("live");
  await page.locator(".device.warning").first().waitFor({ state: "detached" });
  await tab("Alertas");
  await page.locator("tbody td").first().waitFor();
  await check("alerts");
  await tab("Histórico");
  await page.locator("tbody td").first().waitFor();
  await btn("Próxima").click();
  await page.locator("tbody td").first().waitFor();
  await check("history");
  // Switching between both logs used to leave their animated titles in the DOM.
  for (let visit = 0; visit < 3; visit++) {
    for (const [name, title] of [
      ["Alertas", "Registro de alertas"],
      ["Histórico", "Histórico de leituras"],
      ["Visão geral", "Monitoramento"],
    ]) {
      await tab(name);
      assert.deepEqual(await page.locator("main h1").allTextContents(), [
        title,
      ]);
      assert.equal(
        await page.locator(".logs").count(),
        name === "Visão geral" ? 0 : 1,
      );
    }
  }
  const scenes = page.locator(".showcase");
  const model = scenes.getByRole("slider");
  await page.emulateMedia({ reducedMotion: "reduce" });
  await model.press("End");
  assert.equal(await model.getAttribute("aria-valuenow"), "14");
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await btn("Academia").click();
  await btn("Simular sprint").click();
  await scenes.locator(".surge").filter({ hasText: "178" }).waitFor();
  await btn("Encerrar sprint").click();
  await check("academy");
  await btn("Benefícios").click();
  await scenes.getByLabel("Fonte de passos").selectOption("sensor-02");
  await btn("Completar 10 mil passos").click();
  await scenes.getByText("Cupom liberado").waitFor();
  await check("benefits");
  await tab("Histórico");
  await page
    .locator("tbody tr")
    .filter({ hasText: "HPlus" })
    .filter({ hasText: "10.000" })
    .first()
    .waitFor();
  await tab("Visão geral");
  await btn("Campo").click();
  await btn("Simular perda de sinal").click();
  await scenes.getByText("Aguardando sinal…").waitFor();
  await scenes.getByText(/Chamado aberto/).waitFor({ timeout: 16000 });
  await check("field");
  await btn("Restaurar sinal").click();
  await scenes.getByText("Central conectada").waitFor();
  await btn("Ocultar casos de uso").click();
  assert.equal(await scenes.locator(".case-stage").count(), 0);
  await btn("Mostrar casos de uso").click();
  await scenes.locator(".source-feed").waitFor();
  assert.deepEqual(errors, []);
  console.log("Demo OK");
} finally {
  await browser.close();
}
