-- CreateEnum
CREATE TYPE "BatchRecordStatus" AS ENUM ('IN_REVIEW', 'PENDING_QA', 'RELEASED', 'REJECTED');

-- CreateEnum
CREATE TYPE "LabResultType" AS ENUM ('OOS', 'OOT');

-- CreateEnum
CREATE TYPE "LabInvestigationStatus" AS ENUM ('PHASE_I', 'PHASE_II', 'PENDING_QA', 'CLOSED');

-- CreateEnum
CREATE TYPE "LabConclusion" AS ENUM ('CONFIRMED', 'INVALIDATED', 'INCONCLUSIVE');

-- CreateEnum
CREATE TYPE "ValidationType" AS ENUM ('PROCESS', 'CLEANING', 'ANALYTICAL_METHOD', 'COMPUTERIZED_SYSTEM');

-- CreateEnum
CREATE TYPE "ValidationStatus" AS ENUM ('DRAFT', 'PROTOCOL_APPROVED', 'EXECUTED', 'VALIDATED', 'FAILED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "CleanroomGrade" AS ENUM ('A', 'B', 'C', 'D', 'CNC');

-- CreateEnum
CREATE TYPE "EmTestType" AS ENUM ('PARTICLES_05', 'PARTICLES_5', 'ACTIVE_AIR', 'SETTLE_PLATE', 'CONTACT_PLATE', 'GLOVE_PRINT');

-- CreateEnum
CREATE TYPE "EmResultStatus" AS ENUM ('OK', 'ALERT', 'ACTION');

-- CreateTable
CREATE TABLE "BatchRecord" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "lotId" TEXT NOT NULL,
    "batchSize" DOUBLE PRECISION NOT NULL,
    "unit" TEXT NOT NULL,
    "manufacturedAt" TIMESTAMP(3) NOT NULL,
    "theoreticalYield" DOUBLE PRECISION NOT NULL,
    "actualYield" DOUBLE PRECISION,
    "yieldMin" DOUBLE PRECISION NOT NULL DEFAULT 95,
    "yieldMax" DOUBLE PRECISION NOT NULL DEFAULT 102,
    "checklist" JSONB NOT NULL,
    "notes" TEXT,
    "status" "BatchRecordStatus" NOT NULL DEFAULT 'IN_REVIEW',
    "preparedById" TEXT NOT NULL,
    "submittedAt" TIMESTAMP(3),
    "decidedById" TEXT,
    "decidedAt" TIMESTAMP(3),
    "decisionComment" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BatchRecord_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LabInvestigation" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "type" "LabResultType" NOT NULL,
    "productId" TEXT,
    "lotId" TEXT,
    "sampleRef" TEXT,
    "test" TEXT NOT NULL,
    "method" TEXT,
    "specification" TEXT NOT NULL,
    "lowerLimit" DOUBLE PRECISION,
    "upperLimit" DOUBLE PRECISION,
    "result" DOUBLE PRECISION NOT NULL,
    "unit" TEXT NOT NULL,
    "analystId" TEXT NOT NULL,
    "equipmentId" TEXT,
    "detectedAt" TIMESTAMP(3) NOT NULL,
    "status" "LabInvestigationStatus" NOT NULL DEFAULT 'PHASE_I',
    "phase1Findings" TEXT,
    "labError" BOOLEAN,
    "retestResults" TEXT,
    "phase2Findings" TEXT,
    "rootCause" TEXT,
    "conclusion" "LabConclusion",
    "deviationId" TEXT,
    "previousLotStatus" "LotStatus",
    "submittedById" TEXT,
    "closeComment" TEXT,
    "closedById" TEXT,
    "closedAt" TIMESTAMP(3),
    "recordedById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LabInvestigation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Validation" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "type" "ValidationType" NOT NULL,
    "title" TEXT NOT NULL,
    "scope" TEXT NOT NULL,
    "productId" TEXT,
    "processId" TEXT NOT NULL,
    "systemOrEquipment" TEXT,
    "gampCategory" INTEGER,
    "protocolRef" TEXT NOT NULL,
    "acceptanceCriteria" TEXT NOT NULL,
    "revalidationMonths" INTEGER,
    "status" "ValidationStatus" NOT NULL DEFAULT 'DRAFT',
    "results" TEXT,
    "deviationsSummary" TEXT,
    "conclusion" TEXT,
    "passed" BOOLEAN,
    "executedAt" TIMESTAMP(3),
    "executedById" TEXT,
    "preparedById" TEXT NOT NULL,
    "protocolApprovedById" TEXT,
    "protocolApprovedAt" TIMESTAMP(3),
    "reportApprovedById" TEXT,
    "reportApprovedAt" TIMESTAMP(3),
    "revalidationDue" TIMESTAMP(3),
    "cancelReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Validation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MonitoringPoint" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "room" TEXT NOT NULL,
    "grade" "CleanroomGrade" NOT NULL,
    "testType" "EmTestType" NOT NULL,
    "alertLimit" DOUBLE PRECISION,
    "actionLimit" DOUBLE PRECISION NOT NULL,
    "unit" TEXT NOT NULL,
    "processId" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MonitoringPoint_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MonitoringResult" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "pointId" TEXT NOT NULL,
    "sampledAt" TIMESTAMP(3) NOT NULL,
    "value" DOUBLE PRECISION NOT NULL,
    "status" "EmResultStatus" NOT NULL,
    "comment" TEXT,
    "deviationId" TEXT,
    "recordedById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MonitoringResult_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "BatchRecord_organizationId_status_idx" ON "BatchRecord"("organizationId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "BatchRecord_organizationId_code_key" ON "BatchRecord"("organizationId", "code");

-- CreateIndex
CREATE UNIQUE INDEX "BatchRecord_organizationId_lotId_key" ON "BatchRecord"("organizationId", "lotId");

-- CreateIndex
CREATE INDEX "LabInvestigation_organizationId_status_idx" ON "LabInvestigation"("organizationId", "status");

-- CreateIndex
CREATE INDEX "LabInvestigation_organizationId_lotId_idx" ON "LabInvestigation"("organizationId", "lotId");

-- CreateIndex
CREATE UNIQUE INDEX "LabInvestigation_organizationId_code_key" ON "LabInvestigation"("organizationId", "code");

-- CreateIndex
CREATE INDEX "Validation_organizationId_status_idx" ON "Validation"("organizationId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "Validation_organizationId_code_key" ON "Validation"("organizationId", "code");

-- CreateIndex
CREATE INDEX "MonitoringPoint_organizationId_idx" ON "MonitoringPoint"("organizationId");

-- CreateIndex
CREATE UNIQUE INDEX "MonitoringPoint_organizationId_code_key" ON "MonitoringPoint"("organizationId", "code");

-- CreateIndex
CREATE INDEX "MonitoringResult_organizationId_pointId_sampledAt_idx" ON "MonitoringResult"("organizationId", "pointId", "sampledAt");

-- AddForeignKey
ALTER TABLE "MonitoringResult" ADD CONSTRAINT "MonitoringResult_pointId_fkey" FOREIGN KEY ("pointId") REFERENCES "MonitoringPoint"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Integridad de datos: los resultados de monitoreo ambiental son registros originales; solo se vinculan a su desviación.
CREATE OR REPLACE FUNCTION monitoring_result_immutable() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'MonitoringResult es de solo inserción: DELETE no permitido';
  END IF;
  IF NEW."value" IS DISTINCT FROM OLD."value" OR NEW."sampledAt" IS DISTINCT FROM OLD."sampledAt"
     OR NEW."pointId" IS DISTINCT FROM OLD."pointId" OR NEW."status" IS DISTINCT FROM OLD."status" THEN
    RAISE EXCEPTION 'MonitoringResult: los valores medidos no se pueden modificar';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "MonitoringResult_immutable"
  BEFORE UPDATE OR DELETE ON "MonitoringResult"
  FOR EACH ROW EXECUTE FUNCTION monitoring_result_immutable();
