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
      if (process.env.SHOTS && [1360, 320].includes(width))
        await page.screenshot({
          path: process.env.SHOTS + "/" + name + width + ".png",
          fullPage: true,
        });
    }
    console.log(name, "responsive");
  };
  await page.goto(process.argv[2] || "http://127.0.0.1:18876/VitalSync/");
  await page.locator(".device").first().waitFor();
  assert.equal(await page.locator(".device").count(), 6);
  await check("dashboard");
  await tab("Laboratório");
  await btn("Decodificar").click();
  await page.getByRole("status").filter({ hasText: "178" }).waitFor();
  await check("lab");
  await page.getByLabel("Valor hexadecimal").fill("00 4E");
  await btn("Decodificar").click();
  await page.getByRole("status").filter({ hasText: "78" }).waitFor();
  await tab("Replay");
  await page.locator(".track").first().waitFor();
  assert.equal(await page.locator(".track").count(), 6);
  await btn("Reproduzir").click();
  await page.waitForTimeout(850);
  await btn("Pausar").click();
  await page.locator(".moments button").first().click();
  await check("replay");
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
  assert.deepEqual(errors, []);
  console.log("Demo OK");
} finally {
  await browser.close();
}
