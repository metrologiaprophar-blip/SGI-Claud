import { expect, test, type Page } from "@playwright/test";

const PASSWORD = process.env.SEED_ADMIN_PASSWORD || "ChangeMe!2026";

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

test("datalogger con lecturas fuera de rango abre una excursión que QA evalúa con firma", async ({
  page,
}) => {
  await login(page, "bodega");
  await page.goto("/almacen/areas-sensores");
  await page.getByTestId("areas-table").getByRole("link", { name: "CF-02" }).click();
  await page.waitForURL(/\/almacen\/areas-sensores\/c/);
  await page.getByRole("button", { name: "Importar datalogger (CSV)" }).click();
  const form = page.getByTestId("form-import-csv");
  const csv = [
    "fecha;temperatura;humedad",
    "10/01/2026 08:00;5,1;50",
    "10/01/2026 08:15;9,4;50",
    "10/01/2026 08:30;10,2;51",
    "10/01/2026 08:45;6,0;50",
  ].join("\n");
  await form
    .locator('input[type="file"]')
    .setInputFiles({ name: "cf-02.csv", mimeType: "text/csv", buffer: Buffer.from(csv) });
  await form.getByRole("button", { name: "Importar datalogger (CSV)" }).click();
  await expect(form).toBeHidden();
  await expect(page.getByTestId("readings-table")).toBeVisible();
  await page.goto("/almacen/excursiones");
  const row = page.getByTestId("excursions-table").getByRole("row").filter({ hasText: "CF-02" });
  await expect(row).toContainText("9.4…10.2 °C");
  await row.getByRole("link").click();
  await expect(page.getByText("Pendiente de evaluación").first()).toBeVisible();
  await logout(page);

  await login(page, "calidad");
  await page.goto("/almacen/excursiones");
  await page
    .getByTestId("excursions-table")
    .getByRole("row")
    .filter({ hasText: "CF-02" })
    .getByRole("link")
    .click();
  const assess = page.getByTestId("form-assess-excursion");
  await assess
    .getByLabel("Evaluación del impacto en el producto")
    .fill("Exposición de 30 minutos hasta 10,2 °C cubierta por el estudio de estabilidad.");
  await assess.getByLabel("Decisión").selectOption("RELEASE_JUSTIFIED");
  await assess.getByLabel("Contraseña para firmar").fill(PASSWORD);
  await assess.getByRole("button", { name: "Evaluar impacto" }).click();
  await expect(page.getByText("Evaluada").first()).toBeVisible();
  await expect(page.getByTestId("signatures-table")).toContainText("Firma íntegra");
  await logout(page);
});

test("recepción en cuarentena, liberación por QA y despacho con FEFO", async ({ page }) => {
  await login(page, "bodega");
  for (const [lot, expiry] of [
    ["E2E-A", inDays(200)],
    ["E2E-B", inDays(500)],
  ] as const) {
    await page.goto("/almacen/recepcion");
    await page.getByRole("button", { name: "Nueva recepción" }).click();
    const form = page.getByTestId("form-create-receipt");
    await form.getByLabel("Proveedor", { exact: true }).fill("Laboratorio proveedor");
    await form
      .getByLabel("Producto")
      .selectOption({ label: "PT-0001 · Paracetamol 500 mg tabletas" });
    await form.getByLabel("Lote").fill(lot);
    await form.getByLabel("Vencimiento").fill(expiry);
    await form.getByLabel("Cantidad").fill("100");
    await form.getByLabel("Unidad").fill("cajas");
    await form.getByLabel("Embalaje íntegro y rotulado correcto").check();
    await form.getByLabel("Documentación conforme (factura, CoA, guía)").check();
    await form.getByRole("button", { name: "Nueva recepción" }).click();
    await expect(page).toHaveURL(/\/almacen\/recepcion\/c/);
    await expect(page.getByText("En cuarentena").first()).toBeVisible();
    // Quien registra no decide.
    await expect(page.getByTestId("form-decide-receipt")).toHaveCount(0);
  }
  await logout(page);

  await login(page, "calidad");
  await page.goto("/almacen/recepcion");
  const links = page.getByTestId("receipts-table").getByRole("row").filter({ hasText: "E2E-" });
  await expect(links).toHaveCount(2);
  for (let i = 0; i < 2; i++) {
    await page.goto("/almacen/recepcion");
    await page
      .getByTestId("receipts-table")
      .getByRole("row")
      .filter({ hasText: "En cuarentena" })
      .filter({ hasText: "E2E-" })
      .first()
      .getByRole("link")
      .click();
    const decide = page.getByTestId("form-decide-receipt");
    await decide.getByLabel("Contraseña para firmar").fill(PASSWORD);
    await decide.getByRole("button", { name: "Liberar" }).click();
    await expect(page.getByText("Liberada").first()).toBeVisible();
  }
  await logout(page);

  await login(page, "bodega");
  await page.goto("/almacen/despacho-transporte");
  await page.getByRole("button", { name: "Nuevo despacho" }).click();
  const ship = page.getByTestId("form-create-shipment");
  await ship.getByLabel("Cliente").fill("Farmacia Central");
  await ship.getByLabel("Destino").fill("Quito, Av. Amazonas");
  await ship.getByLabel("Transportista").fill("Transportes Andinos");
  const lotSelect = ship.getByLabel("Lote 1");
  const lotValue = await lotSelect.locator("option", { hasText: "E2E-B" }).getAttribute("value");
  await lotSelect.selectOption(lotValue!);
  await ship.getByLabel("Cantidad").fill("10");
  await ship.getByLabel("Unidad").fill("cajas");
  await ship.getByRole("button", { name: "Nuevo despacho" }).click();
  await expect(ship.getByRole("alert")).toContainText("FEFO");
  await ship
    .getByLabel("Justificación de excepción FEFO")
    .fill("El cliente exige una vida útil mínima de 12 meses");
  await ship.getByRole("button", { name: "Nuevo despacho" }).click();
  await expect(page).toHaveURL(/\/almacen\/despacho-transporte\/c/);
  await expect(page.getByTestId("shipment-lines")).toContainText("E2E-B");
  await page.getByRole("button", { name: "Confirmar entrega" }).click();
  await expect(page.getByText("Entregado").first()).toBeVisible();
  await logout(page);
});
