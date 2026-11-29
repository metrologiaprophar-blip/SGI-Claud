import type { TenantDb } from "@/server/db/tenant-client";

/** Opciones de los formularios de capacitación. */
export async function trainingOptions(db: TenantDb) {
  const [courses, users, documents] = await Promise.all([
    db.trainingCourse.findMany({
      where: { active: true },
      select: { id: true, code: true, title: true },
      orderBy: { code: "asc" },
    }),
    db.user.findMany({
      where: { status: "ACTIVE", role: { not: "SUPER_ADMIN" } },
      select: { id: true, fullName: true, jobTitle: true },
      orderBy: { fullName: "asc" },
    }),
    db.document.findMany({
      where: { status: "ACTIVE" },
      select: { id: true, code: true, title: true },
      orderBy: { code: "asc" },
    }),
  ]);
  return {
    courses: courses.map((c) => ({ id: c.id, label: `${c.code} · ${c.title}` })),
    users: users.map((u) => ({
      id: u.id,
      label: u.jobTitle ? `${u.fullName} (${u.jobTitle})` : u.fullName,
    })),
    documents: documents.map((d) => ({ id: d.id, label: `${d.code} · ${d.title}` })),
  };
}
