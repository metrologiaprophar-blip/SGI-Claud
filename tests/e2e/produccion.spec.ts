import { expect, test, type Page } from "@playwright/test";

const PASSWORD = process.env.SEED_ADMIN_PASSWORD || "ChangeMe!2026";
const LOT = "E2E-PROD-1";

async function login(page: Page, user: string) {
  await page.goto("/login");
  await page.getByLabel("ID corporativo", { exact: true }).fill("PROPHAR");
  await page.getByLabel("Usuario", { exact: true }).fill(user);
  await page.locator("#password").fill(PASSWORD);
  await page.getByRole("button", { name: "Acceder al portal" }).click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"));
}

async function logout(page: Page) {
  await page.getByTestId("user-menu").click();
  await page.getByTestId("logout").click();
  await expect(page).toHaveURL(/\/login/);
}

const inDays = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);

test.describe.configure({ mode: "serial" });

test("expediente de lote: revisión de producción y liberación por QA", async ({ page }) => {
  await login(page, "produccion");
  await page.goto("/produccion/liberacion-lotes");
  await page.getByRole("button", { name: "Nuevo expediente de lote" }).click();
  const form = page.getByTestId("form-create-batch");
  await form
    .getByLabel("Producto")
    .selectOption({ label: "PT-0001 · Paracetamol 500 mg tabletas" });
  await form.getByLabel("Lote", { exact: true }).fill(LOT);
  await form.getByLabel("Vencimiento").fill(inDays(720));
  await form.getByLabel("Tamaño de lote").fill("100000");
  await form.getByLabel("Unidad").fill("tabletas");
  await form.getByLabel("Rendimiento teórico").fill("100000");
  await form.getByRole("button", { name: "Nuevo expediente de lote" }).click();
  await expect(page).toHaveURL(/\/produccion\/liberacion-lotes\/c/);
  const url = page.url();
  const review = page.getByTestId("form-batch-review");
  await review.getByLabel(/^Rendimiento real/).fill("98500");
  for (const select of await review.locator('select[name^="r_"]').all())
    await select.selectOption("OK");
  await review.getByRole("button", { name: "Guardar revisión" }).click();
  await expect(page.getByText("98.5 %").first()).toBeVisible();
  const submit = page.getByTestId("form-submit-batch");
  await submit.getByLabel("Contraseña para firmar").fill(PASSWORD);
  await submit.getByRole("button", { name: "Enviar a liberación" }).click();
  await expect(page.getByText("Pendiente de QA").first()).toBeVisible();
  await logout(page);

  await login(page, "calidad");
  await page.goto(url);
  const decide = page.getByTestId("form-decide-batch");
  await decide.getByLabel("Contraseña para firmar").fill(PASSWORD);
  await decide.getByRole("button", { name: "Liberar lote" }).click();
  await expect(page.getByTestId("signatures-table")).toContainText("Firma íntegra");
  await expect(page.getByText("Estado del lote: Liberado")).toBeVisible();
  await logout(page);
});

test("OOS: bloquea el lote; error de laboratorio invalidado por QA y el lote vuelve a liberado", async ({
  page,
}) => {
  await login(page, "calidad");
  await page.goto("/calidad/oos-oot");
  await page.getByRole("button", { name: "Registrar resultado OOS/OOT" }).click();
  const form = page.getByTestId("form-create-lab");
  const lotSelect = form.getByLabel("Lote", { exact: true });
  const value = await lotSelect.locator("option", { hasText: LOT }).getAttribute("value");
  await lotSelect.selectOption(value!);
  await form.getByLabel("Ensayo").fill("Valoración");
  await form.getByLabel("Especificación").fill("95,0–105,0 %");
  await form.getByLabel("Límite inferior").fill("95");
  await form.getByLabel("Límite superior").fill("105");
  await form.getByLabel("Resultado", { exact: true }).fill("108.2");
  await form.getByLabel("Unidad").fill("%");
  await form.getByRole("button", { name: "Registrar resultado OOS/OOT" }).click();
  await expect(page).toHaveURL(/\/calidad\/oos-oot\/c/);
  const url = page.url();
  await expect(page.getByText(`El lote ${LOT} está bloqueado`)).toBeVisible();
  const p1 = page.getByTestId("form-lab-phase1");
  await p1
    .getByLabel("Hallazgos de la fase I")
    .fill("Dilución incorrecta del estándar de referencia confirmada por el supervisor.");
  await p1.getByLabel("¿Error de laboratorio confirmado?").selectOption("yes");
  await p1.getByLabel("Reanálisis / remuestreo").fill("Reanálisis con estándar nuevo: 99,6 %");
  await p1.getByLabel("Contraseña para firmar").fill(PASSWORD);
  await p1.getByRole("button", { name: "Concluir fase I" }).click();
  await expect(page.getByText("Pendiente de QA").first()).toBeVisible();
  await logout(page);

  await login(page, "admin");
  await page.goto(url);
  const close = page.getByTestId("form-close-lab");
  await close.getByLabel("Contraseña para firmar").fill(PASSWORD);
  await close.getByRole("button", { name: "Aprobar conclusión" }).click();
  await expect(page.getByText(`${LOT} · Liberado`)).toBeVisible();
  await logout(page);
});

test("monitoreo ambiental: resultado de acción abre una desviación", async ({ page }) => {
  await login(page, "produccion");
  await page.goto("/produccion/monitoreo-ambiental");
  await page.getByTestId("em-points").getByRole("link", { name: "EM-B-01" }).click();
  await page.waitForURL(/\/produccion\/monitoreo-ambiental\/c/);
  await page.getByRole("button", { name: "Registrar resultado" }).click();
  const form = page.getByTestId("form-record-result-EM-B-01");
  await form.getByLabel(/^Valor/).fill("9");
  await form.getByLabel("Comentario").fill("Intervención no planificada durante el llenado");
  await form.getByRole("button", { name: "Registrar resultado" }).click();
  const results = page.getByTestId("em-results");
  await expect(results).toContainText("Acción");
  await expect(results.getByRole("link", { name: /^DEV-/ })).toBeVisible();
  await logout(page);
});
