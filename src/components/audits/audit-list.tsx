import type { AuditType } from "@prisma/client";
import Link from "next/link";
import { getFormatter, getTranslations } from "next-intl/server";
import { ModalButton } from "@/components/forms/modal-button";
import { StatusBadge } from "@/components/quality/status-badge";
import { PageHeader } from "@/components/ui/card";
import { CodeLink } from "@/components/ui/code-link";
import { SimpleTable } from "@/components/ui/simple-table";
import { orgTimezone } from "@/features/quality/shared";
import { listAudits, parseStandards } from "@/features/audits/service";
import { todayInZone } from "@/lib/dates";
import { getServiceContext } from "@/server/action";
import { hasPermission } from "@/server/permissions";
import { auditFormOptions } from "./audit-options";
import { AuditForm } from "./audit-form";

/**
 * Lista de auditorías de un año (todas o de un tipo) con selector de año y alta. La usan el plan anual,
 * las autoinspecciones, las auditorías a proveedores y las inspecciones de la autoridad.
 */
export async function AuditList({
  toolKey,
  path,
  type,
  year,
}: {
  toolKey: string;
  path: string;
  type?: AuditType;
  year: number;
}) {
  const ctx = await getServiceContext();
  const t = await getTranslations();
  const ta = await getTranslations("audits");
  const format = await getFormatter();
  const [rows, canManage, options, tz] = await Promise.all([
    listAudits(ctx.db, { year, type }),
    hasPermission(ctx, "AUDIT_MANAGE"),
    auditFormOptions(ctx.db),
    orgTimezone(ctx),
  ]);
  const f = (k: string) => ta(`fields.${k}`);
  const today = todayInZone(tz);
  const yearLink = (y: number) => (
    <Link
      href={`${path}?anio=${y}`}
      className="text-brand-700 rounded px-2 py-1 hover:bg-slate-100"
    >
      {y}
    </Link>
  );
  return (
    <>
      <PageHeader
        title={t(`nav.tools.${toolKey}`)}
        subtitle={t(`nav.toolDescriptions.${toolKey}`)}
        actions={
          canManage ? (
            <ModalButton label={ta("new")} title={ta("new")}>
              <AuditForm type={type} {...options} defaultLeadId={ctx.actor.id} today={today} />
            </ModalButton>
          ) : null
        }
      />
      <nav aria-label={ta("year")} className="mb-4 flex items-center gap-2 text-sm">
        <span className="text-slate-600">{ta("year")}:</span>
        {yearLink(year - 1)}
        <span
          className="bg-brand-50 text-brand-800 rounded px-2 py-1 font-semibold"
          aria-current="page"
        >
          {year}
        </span>
        {yearLink(year + 1)}
      </nav>
      <SimpleTable
        testId="audits-table"
        empty={ta("empty")}
        headers={[
          f("code"),
          f("plannedDate"),
          f("type"),
          f("title"),
          f("standards"),
          f("findingsCount"),
          f("score"),
          f("status"),
        ]}
        rows={rows.map((a) => ({
          key: a.id,
          cells: [
            <CodeLink key="c" href={`/auditorias/plan-anual/${a.id}`} code={a.code} />,
            <span key="d" className="whitespace-nowrap">
              {format.dateTime(a.plannedDate, { dateStyle: "medium" })}
              {a.status === "PLANNED" && a.plannedDate.toISOString().slice(0, 10) < today && (
                <span className="block text-xs font-medium text-red-700">{ta("overdue")}</span>
              )}
            </span>,
            ta(`type.${a.type}`),
            a.title,
            parseStandards(a.standards)
              .map((s) => t(`nav.standards.${s}`))
              .join(", "),
            a._count.findings,
            a.score === null ? "—" : `${a.score} %`,
            <StatusBadge key="s" value={a.status} label={ta(`status.${a.status}`)} />,
          ],
        }))}
      />
    </>
  );
}

/** Año del parámetro ?anio= (o el actual). */
export function yearParam(value: string | undefined) {
  const n = Number(value);
  return Number.isInteger(n) && n >= 2000 && n <= 2100 ? n : new Date().getUTCFullYear();
}
