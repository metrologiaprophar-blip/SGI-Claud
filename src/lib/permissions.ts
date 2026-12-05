/** Permisos GMP asignables a usuarios (PRD §2). */
export const PERMISSIONS = [
  "DOC_MANAGE",
  "DOC_APPROVE",
  "QA_APPROVE",
  "METROLOGY_MANAGE",
  "METROLOGY_APPROVE",
  "WAREHOUSE_MANAGE",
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
] as const;
export type Permission = (typeof PERMISSIONS)[number];

export function parsePermissions(value: unknown): Permission[] {
  return Array.isArray(value)
    ? value.filter((p): p is Permission => (PERMISSIONS as readonly string[]).includes(p))
    : [];
}
