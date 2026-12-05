-- CreateEnum
CREATE TYPE "OperatingCondition" AS ENUM ('NORMAL', 'ABNORMAL', 'EMERGENCY');

-- CreateEnum
CREATE TYPE "ComplianceStatus" AS ENUM ('NOT_EVALUATED', 'COMPLIANT', 'PARTIAL', 'NON_COMPLIANT');

-- CreateEnum
CREATE TYPE "WasteCategory" AS ENUM ('HAZARDOUS', 'PHARMACEUTICAL', 'BIOLOGICAL', 'RECYCLABLE', 'COMMON');

-- CreateEnum
CREATE TYPE "WasteDisposal" AS ENUM ('INCINERATION', 'TREATMENT', 'RECYCLING', 'LANDFILL', 'RETURN_TO_SUPPLIER');

-- CreateEnum
CREATE TYPE "WasteStatus" AS ENUM ('STORED', 'DELIVERED');

-- CreateEnum
CREATE TYPE "EmergencyType" AS ENUM ('FIRE', 'EARTHQUAKE', 'CHEMICAL_SPILL', 'GAS_LEAK', 'EVACUATION', 'MEDICAL', 'OTHER');

-- CreateEnum
CREATE TYPE "DrillStatus" AS ENUM ('PLANNED', 'EXECUTED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "DrillResult" AS ENUM ('SATISFACTORY', 'NEEDS_IMPROVEMENT', 'UNSATISFACTORY');

-- CreateEnum
CREATE TYPE "HazardType" AS ENUM ('PHYSICAL', 'CHEMICAL', 'BIOLOGICAL', 'ERGONOMIC', 'PSYCHOSOCIAL', 'MECHANICAL', 'ELECTRICAL', 'LOCATIVE');

-- CreateEnum
CREATE TYPE "ControlType" AS ENUM ('ELIMINATION', 'SUBSTITUTION', 'ENGINEERING', 'ADMINISTRATIVE', 'PPE');

-- CreateEnum
CREATE TYPE "OhsRiskLevel" AS ENUM ('TRIVIAL', 'TOLERABLE', 'MODERATE', 'IMPORTANT', 'INTOLERABLE');

-- CreateEnum
CREATE TYPE "IncidentType" AS ENUM ('ACCIDENT', 'NEAR_MISS', 'OCCUPATIONAL_DISEASE', 'ENVIRONMENTAL', 'EMERGENCY');

-- CreateEnum
CREATE TYPE "InjurySeverity" AS ENUM ('NONE', 'FIRST_AID', 'MEDICAL_TREATMENT', 'LOST_TIME', 'FATAL');

-- CreateEnum
CREATE TYPE "IncidentStatus" AS ENUM ('REPORTED', 'INVESTIGATING', 'PENDING_CLOSURE', 'CLOSED');

-- CreateEnum
CREATE TYPE "PpeCategory" AS ENUM ('HEAD', 'EYES_FACE', 'HEARING', 'RESPIRATORY', 'HANDS', 'FEET', 'BODY', 'FALL');

-- CreateEnum
CREATE TYPE "ParticipationType" AS ENUM ('COMMITTEE_MEETING', 'CONSULTATION', 'SAFETY_TALK', 'SUGGESTION');

-- CreateEnum
CREATE TYPE "ParticipationStatus" AS ENUM ('OPEN', 'ANSWERED');

-- AlterEnum
ALTER TYPE "CapaSource" ADD VALUE 'INCIDENT';

-- CreateTable
CREATE TABLE "EnvironmentalAspect" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "processId" TEXT NOT NULL,
    "activity" TEXT NOT NULL,
    "aspect" TEXT NOT NULL,
    "impact" TEXT NOT NULL,
    "condition" "OperatingCondition" NOT NULL,
    "frequency" INTEGER NOT NULL,
    "severity" INTEGER NOT NULL,
    "legalRequirement" BOOLEAN NOT NULL DEFAULT false,
    "score" INTEGER NOT NULL,
    "significant" BOOLEAN NOT NULL,
    "controls" TEXT,
    "ownerId" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EnvironmentalAspect_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LegalRequirement" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "issuer" TEXT NOT NULL,
    "reference" TEXT,
    "requirement" TEXT NOT NULL,
    "standards" JSONB NOT NULL,
    "processId" TEXT,
    "responsibleId" TEXT NOT NULL,
    "status" "ComplianceStatus" NOT NULL DEFAULT 'NOT_EVALUATED',
    "lastEvaluatedAt" TIMESTAMP(3),
    "nextEvaluationDue" TIMESTAMP(3),
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LegalRequirement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LegalEvaluation" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "requirementId" TEXT NOT NULL,
    "evaluatedAt" TIMESTAMP(3) NOT NULL,
    "status" "ComplianceStatus" NOT NULL,
    "evidence" TEXT NOT NULL,
    "actions" TEXT,
    "evaluatedById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LegalEvaluation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WasteRecord" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "category" "WasteCategory" NOT NULL,
    "description" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "quantity" DOUBLE PRECISION NOT NULL,
    "unit" TEXT NOT NULL,
    "generatedAt" TIMESTAMP(3) NOT NULL,
    "status" "WasteStatus" NOT NULL DEFAULT 'STORED',
    "disposal" "WasteDisposal",
    "managerId" TEXT,
    "manifestNumber" TEXT,
    "certificate" TEXT,
    "deliveredAt" TIMESTAMP(3),
    "recordedById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WasteRecord_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EmergencyDrill" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "type" "EmergencyType" NOT NULL,
    "scenario" TEXT NOT NULL,
    "area" TEXT NOT NULL,
    "plannedDate" TIMESTAMP(3) NOT NULL,
    "targetMinutes" DOUBLE PRECISION,
    "status" "DrillStatus" NOT NULL DEFAULT 'PLANNED',
    "executedAt" TIMESTAMP(3),
    "participants" INTEGER,
    "responseMinutes" DOUBLE PRECISION,
    "result" "DrillResult",
    "observations" TEXT,
    "improvements" TEXT,
    "coordinatorId" TEXT NOT NULL,
    "cancelReason" TEXT,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EmergencyDrill_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "HazardAssessment" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "processId" TEXT NOT NULL,
    "activity" TEXT NOT NULL,
    "routine" BOOLEAN NOT NULL DEFAULT true,
    "hazardType" "HazardType" NOT NULL,
    "hazard" TEXT NOT NULL,
    "risk" TEXT NOT NULL,
    "probability" INTEGER NOT NULL,
    "severity" INTEGER NOT NULL,
    "score" INTEGER NOT NULL,
    "level" "OhsRiskLevel" NOT NULL,
    "existingControls" TEXT,
    "controlType" "ControlType",
    "proposedControls" TEXT,
    "residualProbability" INTEGER,
    "residualSeverity" INTEGER,
    "residualLevel" "OhsRiskLevel",
    "ownerId" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "HazardAssessment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Incident" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "type" "IncidentType" NOT NULL,
    "occurredAt" TIMESTAMP(3) NOT NULL,
    "location" TEXT NOT NULL,
    "processId" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "affectedPerson" TEXT,
    "severity" "InjurySeverity" NOT NULL DEFAULT 'NONE',
    "lostDays" INTEGER,
    "immediateActions" TEXT,
    "status" "IncidentStatus" NOT NULL DEFAULT 'REPORTED',
    "investigatorId" TEXT,
    "immediateCauses" TEXT,
    "rootCause" TEXT,
    "lessons" TEXT,
    "authorityReportedAt" TIMESTAMP(3),
    "closeComment" TEXT,
    "closedById" TEXT,
    "closedAt" TIMESTAMP(3),
    "reportedById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Incident_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PpeItem" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "category" "PpeCategory" NOT NULL,
    "standardRef" TEXT,
    "replacementMonths" INTEGER,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PpeItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PpeDelivery" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL,
    "size" TEXT,
    "deliveredAt" TIMESTAMP(3) NOT NULL,
    "replacementDue" TIMESTAMP(3),
    "acknowledgedAt" TIMESTAMP(3),
    "deliveredById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PpeDelivery_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Participation" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "type" "ParticipationType" NOT NULL,
    "title" TEXT NOT NULL,
    "heldAt" TIMESTAMP(3) NOT NULL,
    "participants" TEXT,
    "summary" TEXT NOT NULL,
    "agreements" TEXT,
    "status" "ParticipationStatus" NOT NULL DEFAULT 'OPEN',
    "response" TEXT,
    "respondedById" TEXT,
    "respondedAt" TIMESTAMP(3),
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Participation_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "EnvironmentalAspect_organizationId_significant_idx" ON "EnvironmentalAspect"("organizationId", "significant");

-- CreateIndex
CREATE UNIQUE INDEX "EnvironmentalAspect_organizationId_code_key" ON "EnvironmentalAspect"("organizationId", "code");

-- CreateIndex
CREATE INDEX "LegalRequirement_organizationId_status_idx" ON "LegalRequirement"("organizationId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "LegalRequirement_organizationId_code_key" ON "LegalRequirement"("organizationId", "code");

-- CreateIndex
CREATE INDEX "LegalEvaluation_organizationId_requirementId_idx" ON "LegalEvaluation"("organizationId", "requirementId");

-- CreateIndex
CREATE INDEX "WasteRecord_organizationId_generatedAt_idx" ON "WasteRecord"("organizationId", "generatedAt");

-- CreateIndex
CREATE UNIQUE INDEX "WasteRecord_organizationId_code_key" ON "WasteRecord"("organizationId", "code");

-- CreateIndex
CREATE INDEX "EmergencyDrill_organizationId_plannedDate_idx" ON "EmergencyDrill"("organizationId", "plannedDate");

-- CreateIndex
CREATE UNIQUE INDEX "EmergencyDrill_organizationId_code_key" ON "EmergencyDrill"("organizationId", "code");

-- CreateIndex
CREATE INDEX "HazardAssessment_organizationId_level_idx" ON "HazardAssessment"("organizationId", "level");

-- CreateIndex
CREATE UNIQUE INDEX "HazardAssessment_organizationId_code_key" ON "HazardAssessment"("organizationId", "code");

-- CreateIndex
CREATE INDEX "Incident_organizationId_status_idx" ON "Incident"("organizationId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "Incident_organizationId_code_key" ON "Incident"("organizationId", "code");

-- CreateIndex
CREATE INDEX "PpeItem_organizationId_idx" ON "PpeItem"("organizationId");

-- CreateIndex
CREATE UNIQUE INDEX "PpeItem_organizationId_code_key" ON "PpeItem"("organizationId", "code");

-- CreateIndex
CREATE INDEX "PpeDelivery_organizationId_userId_idx" ON "PpeDelivery"("organizationId", "userId");

-- CreateIndex
CREATE INDEX "Participation_organizationId_type_idx" ON "Participation"("organizationId", "type");

-- CreateIndex
CREATE UNIQUE INDEX "Participation_organizationId_code_key" ON "Participation"("organizationId", "code");

-- AddForeignKey
ALTER TABLE "LegalEvaluation" ADD CONSTRAINT "LegalEvaluation_requirementId_fkey" FOREIGN KEY ("requirementId") REFERENCES "LegalRequirement"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PpeDelivery" ADD CONSTRAINT "PpeDelivery_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "PpeItem"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Integridad de datos: el historial de evaluaciones de cumplimiento legal es de solo inserción.
CREATE OR REPLACE FUNCTION legal_evaluation_immutable() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'LegalEvaluation es de solo inserción: % no permitido', TG_OP;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "LegalEvaluation_immutable"
  BEFORE UPDATE OR DELETE ON "LegalEvaluation"
  FOR EACH ROW EXECUTE FUNCTION legal_evaluation_immutable();
