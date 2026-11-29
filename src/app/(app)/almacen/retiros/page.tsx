import type { Metadata } from "next";
import { getFormatter, getTranslations } from "next-intl/server";
import { ActionForm } from "@/components/forms/action-form";
import { ModalButton } from "@/components/forms/modal-button";
import { StatusBadge } from "@/components/quality/status-badge";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { PageHeader } from "@/components/ui/card";
import { Field, Select, Textarea } from "@/components/ui/field";
import { CodeLink } from "@/components/warehouse/code-link";
import { lotOptions, userOptions } from "@/components/warehouse/options";
import { SimpleTable } from "@/components/warehouse/simple-table";
import { createRecallAction } from "@/features/warehouse/actions";
import { listRecalls } from "@/features/warehouse/recalls";
import { getServiceContext } from "@/server/action";
import { hasPermission } from "@/server/permissions";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("nav.tools");
  return { title: t("recalls") };
}

export default async function RecallsPage() {
  const ctx = await getServiceContext();
  const t = await getTranslations();
  const tw = await getTranslations("warehouse");
  const format = await getFormatter();
  const [rows, qa, lots, users] = await Promise.all([
    listRecalls(ctx.db),
    hasPermission(ctx, "QA_APPROVE"),
    lotOptions(ctx.db),
    userOptions(ctx.db),
  ]);
  const f = (k: string) => tw(`recall.fields.${k}`);
  return (
    <>
      <PageHeader
        title={t("nav.tools.recalls")}
        subtitle={t("nav.toolDescriptions.recalls")}
        actions={
          qa ? (
            <ModalButton label={tw("recall.new")} title={tw("recall.new")}>
              <ActionForm
                id="create-recall"
                action={createRecallAction}
                submitLabel={tw("recall.new")}
              >
                <Alert tone="info">{tw("recall.help")}</Alert>
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field id="rm-type" label={f("type")}>
                    <Select id="rm-type" name="type" defaultValue="MOCK">
                      {(["MOCK", "REAL"] as const).map((x) => (
                        <option key={x} value={x}>
                          {tw(`recallType.${x}`)}
                        </option>
                      ))}
                    </Select>
                  </Field>
                  <Field id="rm-class" label={f("classification")}>
                    <Select id="rm-class" name="classification" defaultValue="CLASS_II">
                      {(["CLASS_I", "CLASS_II", "CLASS_III"] as const).map((x) => (
                        <option key={x} value={x}>
                          {tw(`recallClass.${x}`)}
                        </option>
                      ))}
                    </Select>
                  </Field>
                </div>
                <Field id="rm-lot" label={f("lot")}>
                  <Select id="rm-lot" name="lotId" required defaultValue="">
                    <option value="" disabled>
                      —
                    </option>
                    {lots.map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.label}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field id="rm-coord" label={f("coordinator")}>
                  <Select id="rm-coord" name="coordinatorId" required defaultValue={ctx.actor.id}>
                    {users.map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.fullName}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field id="rm-reason" label={f("reason")}>
                  <Textarea id="rm-reason" name="reason" required minLength={10} maxLength={4000} />
                </Field>
              </ActionForm>
            </ModalButton>
          ) : null
        }
      />
      <SimpleTable
        testId="recalls-table"
        empty={tw("recall.empty")}
        headers={[
          f("code"),
          f("type"),
          f("startedAt"),
          f("lot"),
          f("classification"),
          f("recovery"),
          f("status"),
        ]}
        rows={rows.map((r) => ({
          key: r.id,
          cells: [
            <CodeLink key="c" href={`/almacen/retiros/${r.id}`} code={r.code} />,
            <Badge key="t" tone={r.type === "REAL" ? "danger" : "brand"}>
              {tw(`recallType.${r.type}`)}
            </Badge>,
            format.dateTime(r.startedAt, { dateStyle: "medium" }),
            <span key="l">
              <span className="font-mono">{r.lot.lotNumber}</span> · {r.lot.product.code}
            </span>,
            tw(`recallClass.${r.classification}`),
            `${r.recovery.percent} %`,
            <StatusBadge key="s" value={r.status} label={tw(`recallStatus.${r.status}`)} />,
          ],
        }))}
      />
    </>
  );
}
