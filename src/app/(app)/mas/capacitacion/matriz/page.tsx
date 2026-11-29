import type { Metadata } from "next";
import Link from "next/link";
import { getFormatter, getTranslations } from "next-intl/server";
import { StatusBadge } from "@/components/quality/status-badge";
import { Badge } from "@/components/ui/badge";
import { Card, PageHeader } from "@/components/ui/card";
import { trainingMatrix } from "@/features/training/service";
import { getServiceContext } from "@/server/action";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("training");
  return { title: t("matrix") };
}

/** Matriz de capacitación: personas × cursos requeridos con su estado de vigencia. */
export default async function TrainingMatrixPage() {
  const ctx = await getServiceContext();
  const tt = await getTranslations("training");
  const format = await getFormatter();
  const m = await trainingMatrix(ctx.db);
  return (
    <>
      <PageHeader
        title={tt("matrix")}
        subtitle={tt("matrixHelp")}
        actions={
          <Link
            href="/mas/capacitacion"
            className="text-brand-700 self-center text-sm font-medium hover:underline"
          >
            {tt("back")}
          </Link>
        }
      />
      <div className="mb-4 flex flex-wrap gap-3 text-sm">
        <Badge
          tone={m.compliance === null ? "neutral" : m.compliance >= 90 ? "success" : "warning"}
          className="text-base"
        >
          {tt("compliance")}: {m.compliance === null ? "—" : `${m.compliance} %`}
        </Badge>
        <Badge tone="danger">{tt("counts.overdue", { n: m.counts.overdue })}</Badge>
        <Badge tone="warning">{tt("counts.expiring", { n: m.counts.expiring })}</Badge>
        <Badge>{tt("counts.pending", { n: m.counts.pending })}</Badge>
      </div>
      <Card className="overflow-x-auto">
        <table
          className="min-w-full divide-y divide-slate-200 text-sm"
          data-testid="training-matrix"
        >
          <thead className="bg-slate-50 text-left text-xs font-semibold text-slate-500">
            <tr>
              <th scope="col" className="px-4 py-3">
                {tt("fields.person")}
              </th>
              {m.courses.map((c) => (
                <th key={c.id} scope="col" className="px-3 py-3" title={c.title}>
                  <Link
                    href={`/mas/capacitacion/cursos/${c.id}`}
                    className="font-mono hover:underline"
                  >
                    {c.code}
                  </Link>
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {m.users.length === 0 && (
              <tr>
                <td colSpan={m.courses.length + 1} className="px-4 py-8 text-center text-slate-500">
                  {tt("matrixEmpty")}
                </td>
              </tr>
            )}
            {m.users.map((u) => (
              <tr key={u.id}>
                <th scope="row" className="px-4 py-2 text-left font-medium text-slate-800">
                  {u.fullName}
                  {u.jobTitle && (
                    <span className="block text-xs font-normal text-slate-500">{u.jobTitle}</span>
                  )}
                </th>
                {m.courses.map((c) => {
                  const cell = m.cells.get(`${u.id}:${c.id}`);
                  return (
                    <td key={c.id} className="px-3 py-2">
                      {cell ? (
                        <span className="flex flex-col items-start gap-0.5">
                          <StatusBadge
                            value={cell.status}
                            label={tt(`cellStatus.${cell.status}`)}
                          />
                          {cell.validUntil && (
                            <span className="text-[11px] text-slate-500">
                              {format.dateTime(cell.validUntil, { dateStyle: "short" })}
                            </span>
                          )}
                        </span>
                      ) : (
                        <span className="text-slate-300">·</span>
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
    </>
  );
}
