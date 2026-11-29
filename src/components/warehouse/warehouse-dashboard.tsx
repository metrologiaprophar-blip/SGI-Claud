import Link from "next/link";
import { getFormatter, getTranslations } from "next-intl/server";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { warehouseDashboard } from "@/features/warehouse/dashboard";
import type { TenantDb } from "@/server/db/tenant-client";
import { limitsText, readingText } from "./limits";

/** Panel del área Almacén y distribución. */
export async function WarehouseDashboard({ db }: { db: TenantDb }) {
  const d = await warehouseDashboard(db);
  const t = await getTranslations("warehouse");
  const format = await getFormatter();
  const tone = (n: number, bad: "danger" | "warning" = "warning") =>
    n ? bad : ("success" as const);
  const kpis = [
    {
      key: "openExcursions",
      value: d.openExcursions,
      tone: tone(d.openExcursions, "danger"),
      href: "/almacen/excursiones",
    },
    {
      key: "receiptsQuarantine",
      value: d.receiptsQuarantine,
      tone: tone(d.receiptsQuarantine),
      href: "/almacen/recepcion",
    },
    {
      key: "returnsPending",
      value: d.returnsPending,
      tone: tone(d.returnsPending),
      href: "/almacen/devoluciones",
    },
    {
      key: "openRecalls",
      value: d.openRecalls,
      tone: tone(d.openRecalls, "danger"),
      href: "/almacen/retiros",
    },
    {
      key: "shipmentsInTransit",
      value: d.shipmentsInTransit,
      tone: "neutral" as const,
      href: "/almacen/despacho-transporte",
    },
    {
      key: "sensorsInvalid",
      value: d.sensorsInvalid,
      tone: tone(d.sensorsInvalid, "danger"),
      href: "/almacen/areas-sensores",
    },
  ];
  const date = (v: Date | null) => (v ? format.dateTime(v, { dateStyle: "medium" }) : "—");

  return (
    <section className="mt-8 space-y-4" data-testid="warehouse-dashboard">
      <h2 className="text-lg font-semibold text-slate-900">{t("dashboard.title")}</h2>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {kpis.map((k) => (
          <Link key={k.key} href={k.href} className="group">
            <Card className="group-hover:border-brand-300 flex items-center justify-between p-5">
              <span className="text-sm font-medium text-slate-600">{t(`dashboard.${k.key}`)}</span>
              <Badge tone={k.tone} className="text-base">
                {k.value}
              </Badge>
            </Card>
          </Link>
        ))}
      </div>
      <Card className="p-5">
        <h3 className="mb-3 font-semibold text-slate-900">{t("dashboard.areas")}</h3>
        <ul className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {d.areas.map((a) => (
            <li key={a.id}>
              <Link
                href={`/almacen/areas-sensores/${a.id}`}
                className="hover:border-brand-300 block rounded-lg border border-slate-200 p-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-brand-700 font-mono text-sm font-semibold">{a.code}</span>
                  {a.lastReading ? (
                    <Badge tone={a.lastReading.outOfRange ? "danger" : "success"}>
                      {readingText(a.lastReading)}
                    </Badge>
                  ) : (
                    <Badge>{t("dashboard.noReadings")}</Badge>
                  )}
                </div>
                <p className="mt-1 truncate text-sm text-slate-800">{a.name}</p>
                <p className="text-xs text-slate-500">
                  {limitsText(a, t("common.noLimits"))}
                  {a.lastReading &&
                    ` · ${format.dateTime(a.lastReading.readAt, { dateStyle: "short", timeStyle: "short" })}`}
                </p>
                {a.sensorValid === false && (
                  <p className="mt-1 text-xs font-medium text-red-700">
                    {a.sensor?.code}: {t("common.sensorInvalid")}
                  </p>
                )}
              </Link>
            </li>
          ))}
        </ul>
      </Card>
      <div className="grid gap-4 lg:grid-cols-2">
        {d.expiringLots.length > 0 && (
          <Card className="p-5" data-testid="warehouse-expiring-lots">
            <h3 className="mb-2 font-semibold text-slate-900">
              {t("dashboard.expiringLots")} <Badge tone="warning">{d.expiringLots.length}</Badge>
            </h3>
            <ul className="divide-y divide-slate-100 text-sm">
              {d.expiringLots.map((l) => (
                <li key={l.id} className="flex justify-between gap-3 py-2">
                  <span>
                    <span className="font-mono font-semibold">{l.lotNumber}</span> ·{" "}
                    {l.product.code} {l.product.name}
                  </span>
                  <span className="shrink-0 text-xs text-slate-500">{date(l.expiryDate)}</span>
                </li>
              ))}
            </ul>
          </Card>
        )}
        {d.expiringRegistrations.length > 0 && (
          <Card className="p-5" data-testid="warehouse-expiring-registrations">
            <h3 className="mb-2 font-semibold text-slate-900">
              {t("dashboard.expiringRegistrations")}{" "}
              <Badge tone="warning">{d.expiringRegistrations.length}</Badge>
            </h3>
            <ul className="divide-y divide-slate-100 text-sm">
              {d.expiringRegistrations.map((p) => (
                <li key={p.id}>
                  <Link
                    href={`/mas/productos-registros/${p.id}`}
                    className="hover:text-brand-800 flex justify-between gap-3 py-2"
                  >
                    <span>
                      <span className="font-mono font-semibold">{p.code}</span> {p.name} ·{" "}
                      {p.sanitaryRegistration}
                    </span>
                    <span className="shrink-0 text-xs text-slate-500">
                      {date(p.registrationExpiry)}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </Card>
        )}
      </div>
    </section>
  );
}
