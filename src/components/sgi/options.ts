import type { TenantDb } from "@/server/db/tenant-client";

/** Procesos y personas activas para los formularios del SGI. */
export async function sgiOptions(db: TenantDb) {
  const [processes, users] = await Promise.all([
    db.process.findMany({
      where: { active: true },
      select: { id: true, code: true, name: true },
      orderBy: { code: "asc" },
    }),
    db.user.findMany({
      where: { status: "ACTIVE", role: { not: "SUPER_ADMIN" } },
      select: { id: true, fullName: true },
      orderBy: { fullName: "asc" },
    }),
  ]);
  return {
    processes: processes.map((p) => ({ id: p.id, label: `${p.code} · ${p.name}` })),
    users: users.map((u) => ({ id: u.id, label: u.fullName })),
    usersFull: users,
  };
}
