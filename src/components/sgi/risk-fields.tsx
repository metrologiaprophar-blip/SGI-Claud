import { getTranslations } from "next-intl/server";
import type { Risk } from "@prisma/client";
import { Field, Input, Select, Textarea } from "@/components/ui/field";

const CATEGORIES = [
  "PRODUCT_QUALITY",
  "PATIENT_SAFETY",
  "DATA_INTEGRITY",
  "GDP",
  "SUPPLY",
  "OCCUPATIONAL",
  "ENVIRONMENTAL",
  "BUSINESS",
] as const;
const TREATMENTS = ["MITIGATE", "AVOID", "TRANSFER", "ACCEPT"] as const;

/** Selectores 1–5 de severidad, probabilidad y detectabilidad. */
export async function ScoreFields({
  prefix,
  defaults,
}: {
  prefix: string;
  defaults?: { severity: number; probability: number; detectability: number };
}) {
  const t = await getTranslations("sgi.risk");
  return (
    <div className="grid gap-4 sm:grid-cols-3">
      {(["severity", "probability", "detectability"] as const).map((k) => (
        <Field key={k} id={`${prefix}-${k}`} label={t(`fields.${k}`)} help={t(`scaleHelp.${k}`)}>
          <Select id={`${prefix}-${k}`} name={k} defaultValue={String(defaults?.[k] ?? 3)}>
            {[1, 2, 3, 4, 5].map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </Select>
        </Field>
      ))}
    </div>
  );
}

/** Datos descriptivos del riesgo (alta y edición). */
export async function RiskFields({
  risk,
  users,
  processes,
  prefix,
}: {
  risk?: Risk;
  users: { id: string; label: string }[];
  processes?: { id: string; label: string }[];
  prefix: string;
}) {
  const t = await getTranslations("sgi.risk");
  const f = (k: string) => t(`fields.${k}`);
  return (
    <>
      <Field id={`${prefix}-title`} label={f("title")}>
        <Input
          id={`${prefix}-title`}
          name="title"
          required
          minLength={3}
          maxLength={200}
          defaultValue={risk?.title}
        />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        {processes && (
          <Field id={`${prefix}-process`} label={f("process")}>
            <Select id={`${prefix}-process`} name="processId" required defaultValue="">
              <option value="" disabled>
                —
              </option>
              {processes.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </Select>
          </Field>
        )}
        <Field id={`${prefix}-category`} label={f("category")}>
          <Select
            id={`${prefix}-category`}
            name="category"
            defaultValue={risk?.category ?? "PRODUCT_QUALITY"}
          >
            {CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {t(`category.${c}`)}
              </option>
            ))}
          </Select>
        </Field>
      </div>
      <Field id={`${prefix}-hazard`} label={f("hazard")}>
        <Textarea
          id={`${prefix}-hazard`}
          name="hazard"
          required
          minLength={5}
          maxLength={2000}
          defaultValue={risk?.hazard}
          className="min-h-12"
        />
      </Field>
      <Field id={`${prefix}-effect`} label={f("effect")}>
        <Textarea
          id={`${prefix}-effect`}
          name="effect"
          required
          minLength={5}
          maxLength={2000}
          defaultValue={risk?.effect}
          className="min-h-12"
        />
      </Field>
      <Field id={`${prefix}-controls`} label={f("currentControls")}>
        <Textarea
          id={`${prefix}-controls`}
          name="currentControls"
          maxLength={2000}
          defaultValue={risk?.currentControls ?? ""}
          className="min-h-12"
        />
      </Field>
      <div className="grid gap-4 sm:grid-cols-3">
        <Field id={`${prefix}-treatment`} label={f("treatment")}>
          <Select
            id={`${prefix}-treatment`}
            name="treatment"
            defaultValue={risk?.treatment ?? "MITIGATE"}
          >
            {TREATMENTS.map((x) => (
              <option key={x} value={x}>
                {t(`treatment.${x}`)}
              </option>
            ))}
          </Select>
        </Field>
        <Field id={`${prefix}-owner`} label={f("owner")}>
          <Select id={`${prefix}-owner`} name="ownerId" required defaultValue={risk?.ownerId ?? ""}>
            <option value="" disabled>
              —
            </option>
            {users.map((u) => (
              <option key={u.id} value={u.id}>
                {u.label}
              </option>
            ))}
          </Select>
        </Field>
        <Field id={`${prefix}-review`} label={f("reviewDate")}>
          <Input
            id={`${prefix}-review`}
            name="reviewDate"
            type="date"
            defaultValue={risk?.reviewDate?.toISOString().slice(0, 10) ?? ""}
          />
        </Field>
      </div>
    </>
  );
}
