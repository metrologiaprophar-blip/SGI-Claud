import type { TenantDb } from "@/server/db/tenant-client";

/** Opciones para el alta de auditorías: personas, procesos y proveedores (no clientes). */
export async function auditFormOptions(db: TenantDb) {
  const [users, processes, partners] = await Promise.all([
    db.user.findMany({
      where: { status: "ACTIVE", role: { not: "SUPER_ADMIN" } },
      select: { id: true, fullName: true },
      orderBy: { fullName: "asc" },
    }),
    db.process.findMany({
      where: { active: true },
      select: { id: true, code: true, name: true },
      orderBy: { code: "asc" },
    }),
    db.partner.findMany({
      where: { type: { not: "CUSTOMER" } },
      select: { id: true, code: true, name: true },
      orderBy: { code: "asc" },
    }),
  ]);
  return {
    users: users.map((u) => ({ id: u.id, label: u.fullName })),
    processes: processes.map((p) => ({ id: p.id, label: `${p.code} · ${p.name}` })),
    partners: partners.map((p) => ({ id: p.id, label: `${p.code} · ${p.name}` })),
  };
}
