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

async function selectByText(page: Page, label: string, text: string) {
  const select = page.getByLabel(label, { exact: true });
  const value = await select.locator("option", { hasText: text }).first().getAttribute("value");
  await select.selectOption(value!);
}

test.describe.configure({ mode: "serial" });

test("queja: registro, clasificación por QA, investigación firmada y cierre por otro QA", async ({
  page,
}) => {
  await login(page, "bodega");
  await page.goto("/calidad/quejas");
  await page.getByRole("button", { name: "Registrar queja" }).click();
  const form = page.getByTestId("form-create-complaint");
  await form.getByLabel("Reclamante").fill("Farmacia Central");
  await form.getByLabel("Lote").fill("L-2026-01");
  await form
    .getByLabel("Descripción de la queja")
    .fill("Un blíster llegó con dos tabletas partidas.");
  await form.getByRole("button", { name: "Registrar queja" }).click();
  await expect(page).toHaveURL(/\/calidad\/quejas\/c/);
  await expect(page.getByText("Recibida").first()).toBeVisible();
  const url = page.url();
  await logout(page);

  await login(page, "calidad");
  await page.goto(url);
  const triage = page.getByTestId("form-triage-complaint");
  await triage.getByLabel("Clasificación").selectOption("MINOR");
  await selectByText(page, "Investigador", "Jefe de Bodega");
  await triage.getByRole("button", { name: "Clasificar y asignar" }).click();
  await expect(page.getByText("En investigación").first()).toBeVisible();
  await logout(page);

  await login(page, "bodega");
  await page.goto(url);
  const inv = page.getByTestId("form-complaint-investigation");
  await inv
    .getByLabel("Investigación")
    .fill("Se revisó la contramuestra: sin defectos; daño durante el transporte del cliente.");
  await inv.getByLabel("¿Queja procedente?").selectOption("no");
  await inv
    .getByLabel("Respuesta al cliente")
    .fill("Se repuso el blíster y se explicó el resultado de la investigación.");
  await inv.getByRole("button", { name: "Guardar avance" }).click();
  await expect(inv.getByRole("status")).toHaveCount(0);
  const submit = page.getByTestId("form-submit-complaint");
  await submit.getByLabel("Contraseña para firmar").fill(PASSWORD);
  await submit.getByRole("button", { name: "Enviar a QA" }).click();
  await expect(page.getByText("Pendiente de QA").first()).toBeVisible();
  await logout(page);

  await login(page, "calidad");
  await page.goto(url);
  const close = page.getByTestId("form-close-complaint");
  await close.getByLabel("Contraseña para firmar").fill(PASSWORD);
  await close.getByRole("button", { name: "Aprobar y cerrar" }).click();
  await expect(page.getByText("Cerrada").first()).toBeVisible();
  await expect(page.getByTestId("signatures-table")).toContainText("Firma íntegra");
  await logout(page);
});

test("autoinspección: ejecución, hallazgo, informe del auditor líder y cierre por QA", async ({
  page,
}) => {
  await login(page, "calidad");
  await page.goto("/auditorias/autoinspecciones");
  await page.getByRole("button", { name: "Nueva auditoría" }).click();
  const form = page.getByTestId("form-create-audit");
  await form.getByLabel("Título").fill("Autoinspección de bodega");
  await form.getByLabel("Alcance").fill("Recepción, almacenamiento y despacho");
  await form.getByLabel("BPADT", { exact: true }).check();
  await form.getByRole("button", { name: "Nueva auditoría" }).click();
  await expect(page).toHaveURL(/\/auditorias\/plan-anual\/c/);
  const url = page.url();
  await page.getByRole("button", { name: "Añadir ítem" }).click();
  const item = page.getByTestId("form-add-checklist-item");
  await item.getByLabel("Sección").fill("Almacenamiento");
  await item.getByLabel("Requisito").fill("Se aplica FEFO en los despachos.");
  await item.getByRole("button", { name: "Añadir ítem" }).click();
  await expect(page.getByTestId("audit-checklist")).toContainText("FEFO");
  await page
    .getByTestId("form-start-audit")
    .getByRole("button", { name: "Iniciar ejecución" })
    .click();
  await expect(page.getByText("En ejecución").first()).toBeVisible();
  await page.getByTestId("form-checklist-1").getByRole("button", { name: "Guardar" }).click();
  await expect(page.getByTestId("checklist-result-1")).toHaveText("Conforme");
  await page.getByRole("button", { name: "Registrar hallazgo" }).click();
  const finding = page.getByTestId("form-add-finding");
  await finding.getByLabel("Clasificación").selectOption("OBSERVATION");
  await finding.getByLabel("Descripción").fill("Las etiquetas de ubicación están desgastadas.");
  await finding.getByRole("button", { name: "Registrar hallazgo" }).click();
  await expect(page.getByTestId("audit-findings")).toContainText("-H01");
  const report = page.getByTestId("form-issue-report");
  await report
    .getByLabel("Conclusión")
    .fill("Las prácticas de almacenamiento cumplen; una observación.");
  await report.getByLabel("Contraseña para firmar").fill(PASSWORD);
  await report.getByRole("button", { name: "Emitir informe" }).click();
  await expect(page.getByText("Informe emitido").first()).toBeVisible();
  // El auditor líder no puede cerrar su propia auditoría.
  await expect(page.getByTestId("form-close-audit")).toHaveCount(0);
  await logout(page);

  await login(page, "admin");
  await page.goto(url);
  const close = page.getByTestId("form-close-audit");
  await close.getByLabel("Contraseña para firmar").fill(PASSWORD);
  await close.getByRole("button", { name: "Cerrar auditoría" }).click();
  await expect(page.getByText("Cerrada").first()).toBeVisible();
  await expect(page.getByTestId("signatures-table")).toContainText("Firma íntegra");
  await logout(page);
});

test("proveedor evaluado por QA y capacitación registrada en la matriz", async ({ page }) => {
  await login(page, "admin");
  await page.goto("/mas/proveedores-clientes?tipo=CARRIER");
  await page.getByRole("button", { name: "Nuevo proveedor o cliente" }).click();
  const pf = page.getByTestId("form-create-partner");
  await pf.getByLabel("Razón social").fill("Transportes de prueba e2e");
  await pf.getByLabel("RUC").fill("1799999999001");
  await pf.getByRole("button", { name: "Nuevo proveedor o cliente" }).click();
  await expect(page).toHaveURL(/\/mas\/proveedores-clientes\/c/);
  await expect(page.getByText("Pendiente de calificación").first()).toBeVisible();
  await page.getByRole("button", { name: "Evaluar" }).click();
  const ev = page.getByTestId("form-evaluate-partner");
  await ev.getByLabel("Calidad del producto o servicio", { exact: true }).fill("90");
  await ev.getByLabel("Cumplimiento de entregas", { exact: true }).fill("85");
  await ev.getByLabel("Contraseña para firmar").fill(PASSWORD);
  await ev.getByRole("button", { name: "Evaluar" }).click();
  await expect(page.getByTestId("partner-evaluations")).toContainText("88");
  await expect(page.getByText("Aprobado").first()).toBeVisible();

  await page.goto("/mas/capacitacion");
  await page.getByRole("button", { name: "Nuevo curso" }).click();
  const cf = page.getByTestId("form-create-course");
  await cf.getByLabel("Código").fill("E2E-BPADT");
  await cf.getByLabel("Título").fill("Cadena de frío para bodega");
  await cf.getByLabel("Tipo").selectOption("BPADT");
  await cf.getByLabel("Vigencia (meses)").fill("12");
  await cf.getByLabel("Nota mínima").fill("80");
  await cf.getByRole("button", { name: "Nuevo curso" }).click();
  await expect(page).toHaveURL(/\/mas\/capacitacion\/cursos\/c/);
  await page.getByRole("button", { name: "Asignar personas" }).click();
  const as = page.getByTestId("form-assign-course");
  await as.getByLabel("Jefe de Bodega").check();
  await as.getByRole("button", { name: "Asignar personas" }).click();
  await expect(page.getByTestId("course-requirements")).toContainText("Pendiente");
  await page.getByRole("button", { name: "Programar sesión" }).click();
  const sf = page.getByTestId("form-schedule-session");
  await selectByText(page, "Instructor", "Administrador SGI");
  await sf.getByRole("button", { name: "Programar sesión" }).click();
  await expect(page).toHaveURL(/\/mas\/capacitacion\/sesiones\/c/);
  const complete = page.getByTestId("form-complete-session");
  await complete.getByLabel("Nota · Jefe de Bodega", { exact: false }).fill("92");
  await complete.getByLabel("Contraseña para firmar").fill(PASSWORD);
  await complete.getByRole("button", { name: "Registrar sesión realizada" }).click();
  await expect(page.getByTestId("attendances")).toContainText("92");
  await page.goto("/mas/capacitacion/matriz");
  const row = page
    .getByTestId("training-matrix")
    .getByRole("row")
    .filter({ hasText: "Jefe de Bodega" });
  await expect(row).toContainText("Vigente");
  await logout(page);
});
