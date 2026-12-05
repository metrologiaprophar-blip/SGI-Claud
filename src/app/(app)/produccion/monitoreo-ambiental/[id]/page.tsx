import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getFormatter, getTranslations } from "next-intl/server";
import { ModalButton } from "@/components/forms/modal-button";
import { PointForm, ResultForm } from "@/components/production/em-forms";
import { StatusBadge } from "@/components/quality/status-badge";
import { Detail, Section } from "@/components/quality/stepper";
import { sgiOptions } from "@/components/sgi/options";
import { PageHeader } from "@/components/ui/card";
import { getPoint } from "@/features/env-monitoring/service";
import { orgTimezone } from "@/features/quality/shared";
import { localDateTimeInZone } from "@/lib/dates";
import { getServiceContext } from "@/server/action";
import { hasPermission } from "@/server/permissions";

type Params = { params: Promise<{ id: string }> };

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const ctx = await getServiceContext();
  const p = await ctx.db.monitoringPoint.findUnique({
    where: { id: (await params).id },
    select: { code: true },
  });
  return { title: p?.code };
}

export default async function PointPage({ params }: Params) {
  const { id } = await params;
  const ctx = await getServiceContext();
  const p = await getPoint(ctx.db, id);
  if (!p) notFound();
  const te = await getTranslations("production.em");
  const format = await getFormatter();
  const [prod, qc, options, tz] = await Promise.all([
    hasPermission(ctx, "PRODUCTION_MANAGE"),
    hasPermission(ctx, "QC_MANAGE"),
    sgiOptions(ctx.db),
    orgTimezone(ctx),
  ]);
  const f = (k: string) => te(`fields.${k}`);
  return (
    <>
      <PageHeader
        title={
          <>
            <span className="font-mono">{p.code}</span> · {p.name}
          </>
        }
        subtitle={`${p.room} · ${te(`grade.${p.grade}`)}`}
        actions={
          <>
            {(prod || qc) && p.active && (
              <ModalButton label={te("record")} title={te("record")}>
                <ResultForm point={p} now={localDateTimeInZone(tz)} />
              </ModalButton>
            )}
            {prod && (
              <ModalButton label={te("edit")} title={te("edit")} variant="outline">
                <PointForm point={p} processes={options.processes} />
              </ModalButton>
            )}
          </>
        }
      />
      <div className="space-y-6">
        <Section title={te("point")}>
          <dl className="grid gap-4 text-sm sm:grid-cols-2 lg:grid-cols-4">
            <Detail label={f("testType")}>{te(`test.${p.testType}`)}</Detail>
            <Detail label={f("alertLimit")}>
              {p.alertLimit === null ? "—" : `${p.alertLimit} ${p.unit}`}
            </Detail>
            <Detail label={f("actionLimit")}>{`${p.actionLimit} ${p.unit}`}</Detail>
            <Detail label={f("active")}>{p.active ? te("yes") : te("no")}</Detail>
          </dl>
        </Section>
        <Section title={te("results")}>
          {p.results.length === 0 ? (
            <p className="text-sm text-slate-500">{te("noResults")}</p>
          ) : (
            <ul className="divide-y divide-slate-100 text-sm" data-testid="em-results">
              {p.results.map((r) => (
                <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <span>
                    {format.dateTime(r.sampledAt, { dateStyle: "short", timeStyle: "short" })} ·{" "}
                    {r.value} {p.unit}
                    {r.comment && <span className="block text-xs text-slate-600">{r.comment}</span>}
                  </span>
                  <span className="flex items-center gap-2">
                    {r.deviation && (
                      <Link
                        href={`/calidad/desviaciones/${r.deviation.id}`}
                        className="text-brand-700 font-mono text-xs hover:underline"
                      >
                        {r.deviation.code}
                      </Link>
                    )}
                    <StatusBadge value={r.status} label={te(`status.${r.status}`)} />
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Section>
      </div>
    </>
  );
}
