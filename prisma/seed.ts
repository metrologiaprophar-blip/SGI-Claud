/**
 * Datos iniciales: empresa de plataforma (SUPER_ADMIN), PROPHAR (admin + usuario de metrología)
 * y OTRA (solo para pruebas de aislamiento). Idempotente: puede ejecutarse varias veces.
 */
import "dotenv/config";
import { PrismaClient, type Role } from "@prisma/client";
import bcrypt from "bcryptjs";

const prisma = new PrismaClient();
const isProduction = process.env.NODE_ENV === "production";
const DEFAULT_PASSWORD = "ChangeMe!2026";

function password(envVar: string) {
  const value = process.env[envVar]?.trim();
  if (value) return value;
  if (isProduction) throw new Error(`Defina ${envVar} para sembrar en producción.`);
  return DEFAULT_PASSWORD;
}

const forceChange = (process.env.SEED_FORCE_PASSWORD_CHANGE ?? "true") !== "false";

async function upsertOrg(data: {
  code: string;
  name: string;
  taxId?: string;
  isPlatform?: boolean;
}) {
  return prisma.organization.upsert({ where: { code: data.code }, update: {}, create: data });
}

/** Mapa de procesos inicial de PROPHAR (editable después por la empresa). */
const PROCESSES: [string, string][] = [
  ["DIR", "Dirección"],
  ["GC", "Gestión de la Calidad"],
  ["GAC", "Garantía de Calidad"],
  ["CC", "Control de Calidad"],
  ["PRO", "Producción"],
  ["ALM", "Almacenamiento y Distribución"],
  ["MET", "Metrología"],
  ["MAN", "Mantenimiento"],
  ["COM", "Compras"],
  ["VEN", "Ventas"],
  ["RH", "Talento Humano"],
  ["SSA", "Seguridad, Salud y Ambiente"],
];

async function seedProcesses(organizationId: string) {
  for (const [code, name] of PROCESSES) {
    await prisma.process.upsert({
      where: { organizationId_code: { organizationId, code } },
      update: {},
      create: { organizationId, code, name },
    });
  }
}

/**
 * Asegura los permisos GMP de referencia del seed (los añade si faltan, no quita ninguno).
 * Ejecutar el seed de nuevo tras una actualización incorpora los permisos de módulos nuevos.
 */
async function grant(userId: string, permissions: string[]) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { permissions: true },
  });
  if (!user) return;
  const current = Array.isArray(user.permissions) ? (user.permissions as string[]) : [];
  const merged = [...new Set([...current, ...permissions])].sort();
  if (merged.length !== current.length)
    await prisma.user.update({ where: { id: userId }, data: { permissions: merged } });
}

/** Equipos de ejemplo de un laboratorio farmacéutico (solo si la empresa aún no tiene equipos). */
async function seedEquipment(organizationId: string, ownerId: string) {
  if ((await prisma.equipment.count({ where: { organizationId } })) > 0) return;
  const proc = async (code: string) =>
    (
      await prisma.process.findUniqueOrThrow({
        where: { organizationId_code: { organizationId, code } },
      })
    ).id;
  const [cc, alm, met] = [await proc("CC"), await proc("ALM"), await proc("MET")];
  const items = [
    {
      code: "BAL-001",
      name: "Balanza analítica",
      equipmentType: "Balanza",
      manufacturer: "Mettler Toledo",
      model: "XPR205",
      location: "Laboratorio CC",
      processId: cc,
      criticality: "HIGH" as const,
      measurementRange: "0–220 g",
      resolution: "0,01 mg",
      unit: "g",
      maxPermissibleError: 0.0005,
      calibrationIntervalMonths: 12,
      verificationIntervalDays: 30,
    },
    {
      code: "TER-012",
      name: "Termohigrómetro cámara fría 2",
      equipmentType: "Termohigrómetro",
      location: "Almacén – Cámara fría 2",
      processId: alm,
      criticality: "HIGH" as const,
      measurementRange: "-20–60 °C",
      resolution: "0,1 °C",
      unit: "°C",
      maxPermissibleError: 0.5,
      calibrationIntervalMonths: 12,
    },
    {
      code: "PAT-PES-001",
      name: "Juego de pesas patrón E2",
      equipmentType: "Pesas patrón",
      location: "Metrología",
      processId: met,
      criticality: "HIGH" as const,
      isReferenceStandard: true,
      measurementRange: "1 mg–200 g",
      unit: "g",
      calibrationIntervalMonths: 24,
    },
    {
      code: "PH-003",
      name: "pHmetro de mesa",
      equipmentType: "pHmetro",
      location: "Laboratorio CC",
      processId: cc,
      criticality: "MEDIUM" as const,
      measurementRange: "0–14 pH",
      resolution: "0,01 pH",
      unit: "pH",
      maxPermissibleError: 0.05,
      calibrationIntervalMonths: 6,
      verificationIntervalDays: 1,
      maintenanceIntervalMonths: 12,
    },
  ];
  const day = 86_400_000;
  const now = Date.now();
  // Fechas de ejemplo: patrón vigente, balanza que vence pronto, termohigrómetro vencido, pHmetro vigente.
  const dates: Record<string, { last: number; next: number }> = {
    "PAT-PES-001": { last: now - 200 * day, next: now + 530 * day },
    "BAL-001": { last: now - 350 * day, next: now + 15 * day },
    "TER-012": { last: now - 380 * day, next: now - 15 * day },
    "PH-003": { last: now - 60 * day, next: now + 120 * day },
  };
  for (const item of items) {
    const d = dates[item.code]!;
    await prisma.equipment.create({
      data: {
        organizationId,
        ownerId,
        ...item,
        lastCalibrationAt: new Date(d.last),
        nextCalibrationDue: new Date(d.next),
      },
    });
  }
}

/** Áreas de almacenamiento y productos de ejemplo (solo si la empresa aún no tiene áreas). */
async function seedWarehouse(organizationId: string, responsibleId: string) {
  if ((await prisma.storageArea.count({ where: { organizationId } })) > 0) return;
  const sensor = await prisma.equipment.findUnique({
    where: { organizationId_code: { organizationId, code: "TER-012" } },
  });
  const areas = [
    {
      code: "ALM-01",
      name: "Bodega de producto terminado",
      type: "CONTROLLED" as const,
      location: "Planta – Bodega 1",
      tempMin: 15,
      tempMax: 25,
      humidityMax: 65,
    },
    {
      code: "CF-02",
      name: "Cámara fría 2",
      type: "COLD" as const,
      location: "Almacén – Cámara fría 2",
      tempMin: 2,
      tempMax: 8,
      sensorEquipmentId: sensor?.id ?? null,
    },
    {
      code: "CUA-01",
      name: "Cuarentena",
      type: "QUARANTINE" as const,
      location: "Planta – Bodega 1",
      tempMin: 15,
      tempMax: 25,
      humidityMax: 65,
    },
    {
      code: "DEV-01",
      name: "Devoluciones",
      type: "RETURNS" as const,
      location: "Planta – Bodega 1",
      tempMin: 15,
      tempMax: 25,
    },
  ];
  for (const a of areas)
    await prisma.storageArea.create({ data: { organizationId, responsibleId, ...a } });
  const products = [
    {
      code: "PT-0001",
      name: "Paracetamol 500 mg tabletas",
      presentation: "Caja × 20 tabletas",
      storageCondition: "No mayor a 30 °C",
      sanitaryRegistration: "RS-EJEMPLO-0001",
      registrationExpiry: new Date(Date.now() + 600 * 86_400_000),
    },
    {
      code: "PT-0002",
      name: "Suspensión oftálmica",
      presentation: "Frasco gotero × 5 mL",
      storageCondition: "2–8 °C (cadena de frío)",
      requiresColdChain: true,
      sanitaryRegistration: "RS-EJEMPLO-0002",
      registrationExpiry: new Date(Date.now() + 70 * 86_400_000),
    },
  ];
  for (const p of products) await prisma.product.create({ data: { organizationId, ...p } });
}

/** Proveedores, transportista, cliente y cursos de capacitación de ejemplo (F6). */
async function seedPartnersAndTraining(organizationId: string, createdById: string) {
  if ((await prisma.partner.count({ where: { organizationId } })) === 0) {
    const partners = [
      {
        code: "PRV-001",
        name: "Proveedor de principios activos (ejemplo)",
        type: "SUPPLIER" as const,
        category: "Principio activo",
        country: "India",
        critical: true,
      },
      {
        code: "PRV-002",
        name: "Proveedor de material de empaque (ejemplo)",
        type: "SUPPLIER" as const,
        category: "Material de empaque primario",
        country: "Ecuador",
        critical: true,
      },
      {
        code: "TRP-001",
        name: "Transportista con cadena de frío (ejemplo)",
        type: "CARRIER" as const,
        category: "Transporte refrigerado",
        country: "Ecuador",
        critical: true,
      },
      {
        code: "CLI-001",
        name: "Distribuidora farmacéutica (ejemplo)",
        type: "CUSTOMER" as const,
        category: "Distribuidora",
        country: "Ecuador",
        critical: false,
      },
    ];
    for (const p of partners)
      await prisma.partner.create({ data: { organizationId, createdById, ...p } });
  }
  if ((await prisma.trainingCourse.count({ where: { organizationId } })) === 0) {
    const courses = [
      {
        code: "IND-001",
        title: "Inducción al Sistema de Gestión Integrado",
        type: "INDUCTION" as const,
      },
      {
        code: "BPM-001",
        title: "Buenas Prácticas de Manufactura (BPM/GMP)",
        type: "GMP" as const,
        validityMonths: 12,
        passScore: 80,
      },
      {
        code: "BPADT-001",
        title: "Buenas Prácticas de Almacenamiento, Distribución y Transporte",
        type: "BPADT" as const,
        validityMonths: 12,
        passScore: 80,
      },
      {
        code: "INT-001",
        title: "Integridad de datos (ALCOA+)",
        type: "GMP" as const,
        validityMonths: 24,
        passScore: 80,
      },
    ];
    for (const c of courses) await prisma.trainingCourse.create({ data: { organizationId, ...c } });
  }
}

/** Indicadores del SGI (calculados con datos del sistema) y partes interesadas de ejemplo (F7). */
async function seedManagement(organizationId: string, ownerId: string) {
  const gc = await prisma.process.findFirst({ where: { organizationId, code: "GC" } });
  if (gc && (await prisma.indicator.count({ where: { organizationId } })) === 0) {
    const base = { organizationId, processId: gc.id, ownerId, standards: ["GMP", "ISO9001"] };
    const indicators = [
      {
        code: "IND-CAP",
        name: "Cumplimiento de la matriz de capacitación",
        unit: "%",
        formula: "Requisitos vigentes / requisitos asignados × 100",
        frequency: "QUARTERLY" as const,
        direction: "HIGHER_BETTER" as const,
        target: 95,
        warning: 85,
        source: "TRAINING_COMPLIANCE" as const,
        objective: "Personal competente y con capacitación vigente",
      },
      {
        code: "IND-CAL",
        name: "Equipos con calibración vigente",
        unit: "%",
        formula: "Equipos con calibración vigente / equipos que la requieren × 100",
        frequency: "MONTHLY" as const,
        direction: "HIGHER_BETTER" as const,
        target: 100,
        warning: 95,
        source: "CALIBRATION_COMPLIANCE" as const,
        standards: ["GMP", "ISO17025"],
      },
      {
        code: "IND-QJA",
        name: "Quejas de producto recibidas",
        unit: "quejas",
        formula: "Número de quejas registradas en el periodo",
        frequency: "QUARTERLY" as const,
        direction: "LOWER_BETTER" as const,
        target: 2,
        warning: 4,
        source: "COMPLAINTS_RECEIVED" as const,
      },
      {
        code: "IND-EXC",
        name: "Excursiones de temperatura",
        unit: "excursiones",
        formula: "Número de excursiones abiertas en el periodo",
        frequency: "MONTHLY" as const,
        direction: "LOWER_BETTER" as const,
        target: 0,
        warning: 1,
        source: "TEMPERATURE_EXCURSIONS" as const,
        standards: ["BPADT", "GMP"],
      },
      {
        code: "IND-CAPA",
        name: "CAPA cerradas a tiempo",
        unit: "%",
        formula: "CAPA cerradas antes de la fecha objetivo / CAPA cerradas × 100",
        frequency: "QUARTERLY" as const,
        direction: "HIGHER_BETTER" as const,
        target: 90,
        warning: 75,
        source: "CAPA_ON_TIME" as const,
      },
    ];
    for (const i of indicators) await prisma.indicator.create({ data: { ...base, ...i } });
  }
  if ((await prisma.interestedParty.count({ where: { organizationId } })) === 0) {
    const parties = [
      {
        name: "Pacientes",
        type: "EXTERNAL" as const,
        needs: "Medicamentos seguros, eficaces y de calidad",
        standards: ["GMP", "BPADT"],
      },
      {
        name: "ARCSA (autoridad sanitaria)",
        type: "EXTERNAL" as const,
        needs: "Cumplimiento de BPM, BPADT y registros sanitarios",
        standards: ["GMP", "BPADT"],
      },
      {
        name: "Clientes (distribuidoras, farmacias, hospitales)",
        type: "EXTERNAL" as const,
        needs: "Entregas a tiempo y en condiciones de almacenamiento",
        standards: ["ISO9001", "BPADT"],
      },
      {
        name: "Trabajadores",
        type: "INTERNAL" as const,
        needs: "Condiciones de trabajo seguras y capacitación",
        standards: ["ISO45001"],
      },
      {
        name: "Comunidad y autoridad ambiental",
        type: "EXTERNAL" as const,
        needs: "Gestión adecuada de residuos y emisiones",
        standards: ["ISO14001"],
      },
    ];
    for (const p of parties)
      await prisma.interestedParty.create({ data: { organizationId, createdById: ownerId, ...p } });
  }
}

/** Puntos de monitoreo ambiental de ejemplo (límites de acción del Anexo 1, F8). */
async function seedMonitoringPoints(organizationId: string) {
  const pro = await prisma.process.findFirst({ where: { organizationId, code: "PRO" } });
  if (!pro || (await prisma.monitoringPoint.count({ where: { organizationId } })) > 0) return;
  const points = [
    {
      code: "EM-B-01",
      name: "Sala de llenado – placa de sedimentación",
      room: "Llenado estéril",
      grade: "B" as const,
      testType: "SETTLE_PLATE" as const,
      alertLimit: 3,
      actionLimit: 5,
      unit: "UFC/4 h",
    },
    {
      code: "EM-B-02",
      name: "Sala de llenado – partículas ≥ 0,5 µm",
      room: "Llenado estéril",
      grade: "B" as const,
      testType: "PARTICLES_05" as const,
      alertLimit: 250000,
      actionLimit: 352000,
      unit: "part/m³",
    },
    {
      code: "EM-C-01",
      name: "Preparación de soluciones – aire activo",
      room: "Preparación",
      grade: "C" as const,
      testType: "ACTIVE_AIR" as const,
      alertLimit: 50,
      actionLimit: 100,
      unit: "UFC/m³",
    },
    {
      code: "EM-D-01",
      name: "Empaque primario – placa de contacto",
      room: "Empaque",
      grade: "D" as const,
      testType: "CONTACT_PLATE" as const,
      alertLimit: 25,
      actionLimit: 50,
      unit: "UFC/placa",
    },
  ];
  for (const p of points)
    await prisma.monitoringPoint.create({ data: { organizationId, processId: pro.id, ...p } });
}

/** Catálogo de EPP y requisitos legales de ejemplo (F9). Verificar la vigencia de las normas antes de usarlas. */
async function seedHse(organizationId: string, ownerId: string) {
  if ((await prisma.ppeItem.count({ where: { organizationId } })) === 0) {
    const items = [
      {
        code: "EPP-GAF",
        name: "Gafas de seguridad",
        category: "EYES_FACE" as const,
        replacementMonths: 12,
      },
      {
        code: "EPP-GUA",
        name: "Guantes de nitrilo",
        category: "HANDS" as const,
        replacementMonths: 1,
      },
      {
        code: "EPP-RES",
        name: "Respirador media cara con filtros",
        category: "RESPIRATORY" as const,
        replacementMonths: 6,
      },
      {
        code: "EPP-ZAP",
        name: "Calzado de seguridad",
        category: "FEET" as const,
        replacementMonths: 12,
      },
      {
        code: "EPP-AUD",
        name: "Protector auditivo tipo copa",
        category: "HEARING" as const,
        replacementMonths: 24,
      },
    ];
    for (const i of items) await prisma.ppeItem.create({ data: { organizationId, ...i } });
  }
  if ((await prisma.legalRequirement.count({ where: { organizationId } })) === 0) {
    const reqs = [
      {
        code: "LEG-2026-0001",
        title: "Código Orgánico del Ambiente (COA) y su reglamento",
        issuer: "Ministerio del Ambiente",
        requirement:
          "Gestión integral de residuos y desechos peligrosos: registro como generador, almacenamiento temporal y entrega a gestores autorizados con manifiesto.",
        standards: ["ISO14001"],
      },
      {
        code: "LEG-2026-0002",
        title: "Resolución C.D. 513 — Reglamento del Seguro General de Riesgos del Trabajo",
        issuer: "IESS",
        requirement:
          "Notificar los accidentes de trabajo y enfermedades profesionales al IESS dentro del plazo establecido.",
        standards: ["ISO45001"],
      },
    ];
    for (const r of reqs)
      await prisma.legalRequirement.create({
        data: { organizationId, responsibleId: ownerId, createdById: ownerId, ...r },
      });
  }
}

async function upsertUser(
  organizationId: string,
  u: { username: string; fullName: string; role: Role; jobTitle?: string; email?: string },
  plain: string,
) {
  const existing = await prisma.user.findUnique({
    where: { organizationId_username: { organizationId, username: u.username } },
  });
  if (existing) return { user: existing, created: false };
  const user = await prisma.user.create({
    data: {
      organizationId,
      ...u,
      passwordHash: await bcrypt.hash(plain, 12),
      mustChangePassword: forceChange,
    },
  });
  await prisma.auditLog.create({
    data: {
      organizationId,
      action: "user.create",
      entityType: "User",
      entityId: user.id,
      actorName: "seed",
      after: { username: u.username, role: u.role },
    },
  });
  return { user, created: true };
}

async function main() {
  const adminPassword = password("SEED_ADMIN_PASSWORD");
  const superPassword = password("SEED_SUPERADMIN_PASSWORD");

  const platform = await upsertOrg({
    code: "PLATFORM",
    name: "SGI Cloud (plataforma)",
    isPlatform: true,
  });
  const prophar = await upsertOrg({ code: "PROPHAR", name: "PROPHAR S.A." });
  const other = await upsertOrg({ code: "OTRA", name: "Empresa de pruebas (aislamiento)" });

  const results = [
    [
      "PLATFORM",
      await upsertUser(
        platform.id,
        { username: "superadmin", fullName: "Superadministrador", role: "SUPER_ADMIN" },
        superPassword,
      ),
    ],
    [
      "PROPHAR",
      await upsertUser(
        prophar.id,
        {
          username: "admin",
          fullName: "Administrador SGI",
          role: "ADMIN_EMPRESA",
          jobTitle: "Jefe de Garantía de Calidad",
        },
        adminPassword,
      ),
    ],
    [
      "PROPHAR",
      await upsertUser(
        prophar.id,
        {
          username: "metrologia",
          fullName: "Responsable de Metrología",
          role: "USUARIO",
          jobTitle: "Metrología",
        },
        adminPassword,
      ),
    ],
    [
      "PROPHAR",
      await upsertUser(
        prophar.id,
        {
          username: "calidad",
          fullName: "Analista de Garantía de Calidad",
          role: "USUARIO",
          jobTitle: "Analista de Garantía de Calidad",
        },
        adminPassword,
      ),
    ],
    [
      "PROPHAR",
      await upsertUser(
        prophar.id,
        {
          username: "bodega",
          fullName: "Jefe de Bodega",
          role: "USUARIO",
          jobTitle: "Almacenamiento y Distribución",
        },
        adminPassword,
      ),
    ],
    [
      "PROPHAR",
      await upsertUser(
        prophar.id,
        {
          username: "produccion",
          fullName: "Jefe de Producción",
          role: "USUARIO",
          jobTitle: "Producción",
        },
        adminPassword,
      ),
    ],
    [
      "PROPHAR",
      await upsertUser(
        prophar.id,
        {
          username: "sst",
          fullName: "Responsable de Seguridad, Salud y Ambiente",
          role: "USUARIO",
          jobTitle: "Seguridad, Salud y Ambiente",
        },
        adminPassword,
      ),
    ],
    [
      "OTRA",
      await upsertUser(
        other.id,
        { username: "admin", fullName: "Admin Empresa de pruebas", role: "ADMIN_EMPRESA" },
        adminPassword,
      ),
    ],
  ] as const;

  await seedProcesses(prophar.id);
  await seedProcesses(other.id);
  const byName = (code: string, username: string) =>
    results.find(([c, r]) => c === code && r.user.username === username)?.[1].user.id;
  // Circuito documental de ejemplo: metrología elabora, calidad revisa, el jefe de GC aprueba.
  await grant(byName("PROPHAR", "admin")!, [
    "DOC_MANAGE",
    "DOC_APPROVE",
    "QA_APPROVE",
    "METROLOGY_APPROVE",
    "AUDIT_MANAGE",
    "SUPPLIER_MANAGE",
    "TRAINING_MANAGE",
    "SGI_MANAGE",
    "RISK_MANAGE",
    "MANAGEMENT_APPROVE",
    "PRODUCTION_MANAGE",
    "QC_MANAGE",
    "VALIDATION_MANAGE",
    "ENV_MANAGE",
    "OHS_MANAGE",
  ]);
  await grant(byName("PROPHAR", "metrologia")!, ["DOC_MANAGE", "METROLOGY_MANAGE"]);
  await grant(byName("PROPHAR", "calidad")!, [
    "QA_APPROVE",
    "METROLOGY_APPROVE",
    "AUDIT_MANAGE",
    "SGI_MANAGE",
    "RISK_MANAGE",
    "QC_MANAGE",
    "VALIDATION_MANAGE",
  ]);
  await seedEquipment(prophar.id, byName("PROPHAR", "metrologia")!);
  await grant(byName("PROPHAR", "bodega")!, ["WAREHOUSE_MANAGE"]);
  await seedWarehouse(prophar.id, byName("PROPHAR", "bodega")!);
  await seedPartnersAndTraining(prophar.id, byName("PROPHAR", "admin")!);
  await seedManagement(prophar.id, byName("PROPHAR", "calidad")!);
  await grant(byName("PROPHAR", "produccion")!, ["PRODUCTION_MANAGE"]);
  await seedMonitoringPoints(prophar.id);
  await grant(byName("PROPHAR", "sst")!, ["ENV_MANAGE", "OHS_MANAGE"]);
  await seedHse(prophar.id, byName("PROPHAR", "sst")!);
  await grant(byName("OTRA", "admin")!, ["DOC_MANAGE", "DOC_APPROVE", "QA_APPROVE"]);

  console.log("\nSeed completado:");
  for (const [code, r] of results) {
    console.log(
      `  ${r.created ? "creado " : "existía"}  ${code.padEnd(9)} ${r.user.username.padEnd(11)} ${r.user.role}`,
    );
  }
  if (!isProduction) {
    console.log(
      `\nClave inicial (desarrollo): ${process.env.SEED_ADMIN_PASSWORD ? "la de SEED_ADMIN_PASSWORD" : DEFAULT_PASSWORD}`,
    );
    console.log(forceChange ? "Se pedirá cambiarla en el primer acceso.\n" : "");
  }
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
