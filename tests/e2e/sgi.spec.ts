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

test("política: borrador de calidad aprobado con firma por la dirección", async ({ page }) => {
  await login(page, "calidad");
  await page.goto("/sgi/politica");
  await page.getByRole("button", { name: "Nueva versión" }).click();
  const form = page.getByTestId("form-create-policy");
  await form.getByLabel("Título").fill("Política del Sistema de Gestión Integrado");
  await form
    .getByLabel("Declaración de la política")
    .fill(
      "PROPHAR se compromete a fabricar y distribuir medicamentos seguros, eficaces y de calidad, cumpliendo BPM y BPADT.",
    );
  await form.getByRole("button", { name: "Guardar borrador" }).click();
  await expect(page.getByText("Versión 1").first()).toBeVisible();
  // Quien elabora no aprueba.
  await expect(page.getByTestId("form-approve-policy")).toHaveCount(0);
  await logout(page);

  await login(page, "admin");
  await page.goto("/sgi/politica");
  const approve = page.getByTestId("form-approve-policy");
  await approve.getByLabel("Contraseña para firmar").fill(PASSWORD);
  await approve.getByRole("button", { name: "Aprobar política" }).click();
  await expect(page.getByTestId("current-policy")).toContainText("medicamentos seguros");
  await logout(page);
});

test("riesgo ICH Q9: alta alto, reevaluación residual baja", async ({ page }) => {
  await login(page, "calidad");
  await page.goto("/sgi/riesgos");
  await page.getByRole("button", { name: "Nuevo riesgo" }).click();
  const form = page.getByTestId("form-create-risk");
  await form
    .getByLabel("Riesgo", { exact: true })
    .fill("Ruptura de la cadena de frío en transporte");
  await form.getByLabel("Proceso", { exact: true }).selectOption({ index: 1 });
  await form.getByLabel("Categoría").selectOption("GDP");
  await form.getByLabel("Peligro / causa").fill("Falla del equipo de refrigeración del vehículo");
  await form.getByLabel("Efecto / consecuencia").fill("Pérdida de potencia del producto");
  await form.getByLabel("Responsable").selectOption({ label: "Analista de Garantía de Calidad" });
  await form.getByLabel("Severidad").selectOption("5");
  await form.getByLabel("Probabilidad").selectOption("3");
  await form.getByLabel("Detectabilidad").selectOption("3");
  await form
    .getByLabel("Justificación de la evaluación")
    .fill("Evaluación del equipo de distribución");
  await form.getByRole("button", { name: "Nuevo riesgo" }).click();
  await expect(page).toHaveURL(/\/sgi\/riesgos\/c/);
  await expect(page.getByText("Alto · NPR 45").first()).toBeVisible();
  await page.getByRole("button", { name: "Reevaluar" }).click();
  const re = page.getByTestId("form-reassess-risk");
  await re.getByLabel("Probabilidad").selectOption("1");
  await re.getByLabel("Detectabilidad").selectOption("2");
  await re
    .getByLabel("Justificación de la evaluación")
    .fill("Registradores de temperatura en todos los vehículos");
  await re.getByRole("button", { name: "Reevaluar" }).click();
  await expect(page.getByText("Bajo · NPR 10").first()).toBeVisible();
  await expect(page.getByTestId("risk-assessments")).toContainText("Riesgo residual");
  await logout(page);
});

test("indicador: medición del periodo con estado y revisión por la dirección aprobada", async ({
  page,
}) => {
  await login(page, "calidad");
  await page.goto("/sgi/indicadores");
  await page.getByTestId("indicators-table").getByRole("link", { name: "IND-QJA" }).click();
  await page.getByRole("button", { name: "Registrar medición" }).click();
  const m = page.getByTestId("form-record-measurement");
  await m.getByLabel(/^Valor/).fill("1");
  await m.getByRole("button", { name: "Registrar medición" }).click();
  await expect(page.getByTestId("measurements")).toContainText("Cumple");

  await page.goto("/sgi/revision-direccion");
  await page.getByRole("button", { name: "Nueva revisión" }).click();
  const rf = page.getByTestId("form-create-review");
  await rf.getByLabel("Título").fill("Revisión por la dirección anual");
  await rf
    .getByLabel("Participantes")
    .fill("Gerencia general, Dirección técnica, Garantía de Calidad");
  await rf.getByRole("button", { name: "Nueva revisión" }).click();
  await expect(page).toHaveURL(/\/sgi\/revision-direccion\/c/);
  const url = page.url();
  await expect(page.getByTestId("snapshot")).toContainText("Quejas");
  const save = page.getByTestId("form-save-review");
  for (const label of [
    "Estado de las acciones de revisiones anteriores",
    "Cambios en el contexto y partes interesadas",
    "Satisfacción y quejas de clientes",
    "Cumplimiento de objetivos e indicadores",
    "Desempeño de procesos y conformidad del producto",
    "No conformidades, desviaciones y CAPA",
  ]) {
    await save.getByLabel(label).fill(`Análisis: ${label}`);
  }
  await save
    .getByLabel("Conclusión sobre la conveniencia, adecuación y eficacia del SGI")
    .fill("El SGI es conveniente, adecuado y eficaz.");
  await save.getByLabel("Decisiones de mejora").fill("Digitalizar los registros de limpieza.");
  await save.getByLabel("Cambios necesarios en el SGI").fill("Ninguno.");
  await save.getByLabel("Necesidades de recursos").fill("Un analista adicional de QA.");
  await save.getByRole("button", { name: "Guardar" }).click();
  await expect(save.getByRole("alert")).toHaveCount(0);
  await page.reload();
  const submit = page.getByTestId("form-submit-review");
  await submit.getByLabel("Contraseña para firmar").fill(PASSWORD);
  await submit.getByRole("button", { name: "Enviar a aprobación" }).click();
  await expect(page.getByText("Pendiente de aprobación").first()).toBeVisible();
  await logout(page);

  await login(page, "admin");
  await page.goto(url);
  const decide = page.getByTestId("form-decide-review");
  await decide.getByLabel("Contraseña para firmar").fill(PASSWORD);
  await decide.getByRole("button", { name: "Aprobar" }).click();
  await expect(page.getByText("Aprobada").first()).toBeVisible();
  await expect(page.getByTestId("signatures-table")).toContainText("Firma íntegra");
  await logout(page);
});
