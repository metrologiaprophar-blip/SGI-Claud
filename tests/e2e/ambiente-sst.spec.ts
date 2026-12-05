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

test.describe.configure({ mode: "serial" });

test("incidente: reporte de un trabajador, investigación firmada y cierre por SST", async ({
  page,
}) => {
  await login(page, "bodega");
  await page.goto("/ambiente-sst/incidentes-accidentes");
  await page.getByRole("button", { name: "Reportar incidente" }).click();
  const form = page.getByTestId("form-report-incident");
  await form.getByLabel("Lugar").fill("Bodega 1, pasillo 3");
  await form
    .getByLabel("Descripción")
    .fill("Una caja cayó desde el tercer nivel de la estantería sin alcanzar a nadie.");
  await form.getByRole("button", { name: "Reportar incidente" }).click();
  await expect(page).toHaveURL(/\/ambiente-sst\/incidentes-accidentes\/c/);
  const url = page.url();
  await logout(page);

  await login(page, "sst");
  await page.goto(url);
  const assign = page.getByTestId("form-assign-incident");
  const select = assign.getByLabel("Investigador");
  const value = await select
    .locator("option", { hasText: "Administrador SGI" })
    .getAttribute("value");
  await select.selectOption(value!);
  await assign.getByRole("button", { name: "Asignar investigador" }).click();
  await expect(page.getByText("En investigación").first()).toBeVisible();
  await logout(page);

  await login(page, "admin");
  await page.goto(url);
  const inv = page.getByTestId("form-investigate-incident");
  await inv
    .getByLabel("Causas inmediatas")
    .fill("Caja mal apilada sobre el borde de la estantería");
  await inv
    .getByLabel("Causa raíz")
    .fill("No existe un límite de apilamiento señalizado por nivel");
  await inv.getByLabel("Contraseña para firmar").fill(PASSWORD);
  await inv.getByRole("button", { name: "Enviar investigación" }).click();
  await expect(page.getByText("Pendiente de cierre").first()).toBeVisible();
  await logout(page);

  await login(page, "sst");
  await page.goto(url);
  const close = page.getByTestId("form-close-incident");
  await close.getByLabel("Contraseña para firmar").fill(PASSWORD);
  await close.getByRole("button", { name: "Cerrar", exact: true }).click();
  await expect(page.getByTestId("signatures-table")).toContainText("Firma íntegra");
  await expect(page.getByText("Cerrado").first()).toBeVisible();
  await logout(page);
});

test("EPP: SST entrega y el trabajador confirma con su firma", async ({ page }) => {
  await login(page, "sst");
  await page.goto("/ambiente-sst/epp");
  await page.getByRole("button", { name: "Registrar entrega" }).click();
  const form = page.getByTestId("form-deliver-ppe");
  await form
    .getByLabel("EPP", { exact: true })
    .selectOption({ label: "EPP-GAF · Gafas de seguridad" });
  await form.getByLabel("Jefe de Bodega").check();
  await form.getByRole("button", { name: "Registrar entrega" }).click();
  await expect(page.getByTestId("ppe-deliveries")).toContainText("Jefe de Bodega");
  await logout(page);

  await login(page, "bodega");
  await page.goto("/ambiente-sst/epp");
  const mine = page.getByTestId("my-ppe");
  await mine.getByRole("button", { name: "Confirmar recepción" }).click();
  const ack = page.locator('[data-testid^="form-ack-ppe-"]');
  await ack.getByLabel("Contraseña para firmar").fill(PASSWORD);
  await ack.getByRole("button", { name: "Confirmar recepción" }).click();
  await expect(mine).toContainText("Recepción confirmada");
  await logout(page);
});

test("ambiente: aspecto significativo y evaluación de la matriz legal", async ({ page }) => {
  await login(page, "sst");
  await page.goto("/ambiente-sst/aspectos-impactos");
  await page.getByRole("button", { name: "Nuevo aspecto" }).click();
  const form = page.getByTestId("form-create-aspect");
  await form.getByLabel("Proceso").selectOption({ index: 1 });
  await form.getByLabel("Actividad").fill("Lavado de equipos de fabricación");
  await form.getByLabel("Aspecto ambiental").fill("Descarga de efluentes con detergentes");
  await form.getByLabel("Impacto ambiental").fill("Contaminación del agua");
  await form.getByLabel("Frecuencia").selectOption("4");
  await form.getByLabel("Severidad").selectOption("3");
  await form
    .getByLabel("Responsable")
    .selectOption({ label: "Responsable de Seguridad, Salud y Ambiente" });
  await form.getByRole("button", { name: "Nuevo aspecto" }).click();
  const row = page
    .getByTestId("aspects-table")
    .getByRole("row")
    .filter({ hasText: "Descarga de efluentes" });
  await expect(row).toContainText("4×3 = 12");
  await expect(row).toContainText("Sí");

  await page.goto("/ambiente-sst/matriz-legal");
  await page.getByTestId("legal-table").getByRole("link", { name: "LEG-2026-0001" }).click();
  await page.waitForURL(/\/ambiente-sst\/matriz-legal\/c/);
  await page.getByRole("button", { name: "Evaluar cumplimiento" }).click();
  const ev = page.getByTestId("form-evaluate-legal");
  await ev
    .getByLabel("Evidencia")
    .fill("Registro de generador vigente y manifiestos del año archivados");
  await ev.getByRole("button", { name: "Evaluar cumplimiento" }).click();
  await expect(page.getByTestId("legal-evaluations")).toContainText("Registro de generador");
  await logout(page);
});
