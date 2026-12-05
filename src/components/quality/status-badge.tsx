import { Badge } from "@/components/ui/badge";

type Tone = "neutral" | "brand" | "success" | "warning" | "danger";

const TONES: Record<string, Tone> = {
  // Desviaciones
  REPORTED: "warning",
  UNDER_INVESTIGATION: "brand",
  PENDING_QA: "warning",
  // CAPA
  OPEN: "warning",
  IN_PROGRESS: "brand",
  EFFECTIVENESS_CHECK: "warning",
  // Cambios
  DRAFT: "neutral",
  IN_ASSESSMENT: "warning",
  APPROVED: "brand",
  IMPLEMENTED: "brand",
  REJECTED: "danger",
  // Almacén y distribución
  QUARANTINE: "warning",
  RELEASED: "success",
  RECALLED: "danger",
  SHIPPED: "brand",
  DELIVERED: "success",
  INCIDENT: "danger",
  RESTOCKED: "success",
  DESTROYED: "neutral",
  INVESTIGATION: "warning",
  // Auditorías, quejas, proveedores y capacitación
  PLANNED: "neutral",
  RECEIVED: "warning",
  PENDING: "warning",
  CONDITIONAL: "warning",
  SUSPENDED: "danger",
  DISQUALIFIED: "danger",
  COMPLETED: "success",
  CURRENT: "success",
  EXPIRING: "warning",
  EXPIRED: "danger",
  OVERDUE: "danger",
  // SGI
  MET: "success",
  WARNING: "warning",
  NOT_MET: "danger",
  HIGH: "danger",
  MEDIUM: "warning",
  LOW: "success",
  MONITORING: "brand",
  IN_PREPARATION: "neutral",
  PENDING_APPROVAL: "warning",
  SUPERSEDED: "neutral",
  // Producción y laboratorio
  IN_REVIEW: "neutral",
  PHASE_I: "warning",
  PHASE_II: "warning",
  PROTOCOL_APPROVED: "brand",
  EXECUTED: "warning",
  VALIDATED: "success",
  FAILED: "danger",
  OK: "success",
  ALERT: "warning",
  ACTION: "danger",
  // Ambiente y SST
  STORED: "warning",
  COMPLIANT: "success",
  PARTIAL: "warning",
  NON_COMPLIANT: "danger",
  NOT_EVALUATED: "neutral",
  TRIVIAL: "success",
  TOLERABLE: "success",
  MODERATE: "warning",
  IMPORTANT: "danger",
  INTOLERABLE: "danger",
  INVESTIGATING: "warning",
  PENDING_CLOSURE: "warning",
  ANSWERED: "success",
  SATISFACTORY: "success",
  NEEDS_IMPROVEMENT: "warning",
  UNSATISFACTORY: "danger",
  // Comunes
  CLOSED: "success",
  CANCELLED: "neutral",
  // Clasificación
  MINOR: "neutral",
  MAJOR: "warning",
  CRITICAL: "danger",
};

export function StatusBadge({ value, label }: { value: string; label: string }) {
  return (
    <Badge tone={TONES[value] ?? "neutral"} className="whitespace-nowrap">
      {label}
    </Badge>
  );
}
