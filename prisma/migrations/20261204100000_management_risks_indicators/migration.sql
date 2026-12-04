-- CreateEnum
CREATE TYPE "SwotType" AS ENUM ('STRENGTH', 'WEAKNESS', 'OPPORTUNITY', 'THREAT');

-- CreateEnum
CREATE TYPE "PartyType" AS ENUM ('INTERNAL', 'EXTERNAL');

-- CreateEnum
CREATE TYPE "PolicyStatus" AS ENUM ('DRAFT', 'APPROVED', 'SUPERSEDED');

-- CreateEnum
CREATE TYPE "RiskCategory" AS ENUM ('PRODUCT_QUALITY', 'PATIENT_SAFETY', 'DATA_INTEGRITY', 'GDP', 'SUPPLY', 'OCCUPATIONAL', 'ENVIRONMENTAL', 'BUSINESS');

-- CreateEnum
CREATE TYPE "RiskTreatment" AS ENUM ('ACCEPT', 'MITIGATE', 'TRANSFER', 'AVOID');

-- CreateEnum
CREATE TYPE "RiskStatus" AS ENUM ('OPEN', 'MONITORING', 'CLOSED');

-- CreateEnum
CREATE TYPE "AssessmentKind" AS ENUM ('INITIAL', 'REASSESSMENT', 'RESIDUAL');

-- CreateEnum
CREATE TYPE "IndicatorFrequency" AS ENUM ('MONTHLY', 'QUARTERLY', 'SEMIANNUAL', 'ANNUAL');

-- CreateEnum
CREATE TYPE "IndicatorDirection" AS ENUM ('HIGHER_BETTER', 'LOWER_BETTER');

-- CreateEnum
CREATE TYPE "IndicatorSource" AS ENUM ('MANUAL', 'TRAINING_COMPLIANCE', 'CALIBRATION_COMPLIANCE', 'COMPLAINTS_RECEIVED', 'TEMPERATURE_EXCURSIONS', 'AUDIT_PLAN_PROGRESS', 'CAPA_ON_TIME');

-- CreateEnum
CREATE TYPE "MeasurementStatus" AS ENUM ('MET', 'WARNING', 'NOT_MET');

-- CreateEnum
CREATE TYPE "ReviewStatus" AS ENUM ('IN_PREPARATION', 'PENDING_APPROVAL', 'APPROVED', 'CANCELLED');

-- AlterEnum
ALTER TYPE "CapaSource" ADD VALUE 'INDICATOR';

-- AlterTable
ALTER TABLE "QualityAction" ADD COLUMN     "reviewId" TEXT,
ADD COLUMN     "riskId" TEXT;

-- CreateTable
CREATE TABLE "ContextIssue" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "type" "SwotType" NOT NULL,
    "description" TEXT NOT NULL,
    "impact" TEXT,
    "processId" TEXT,
    "standards" JSONB NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ContextIssue_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InterestedParty" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "type" "PartyType" NOT NULL,
    "needs" TEXT NOT NULL,
    "expectations" TEXT,
    "response" TEXT,
    "monitoring" TEXT,
    "standards" JSONB NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "InterestedParty_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PolicyVersion" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "objectives" TEXT,
    "changeSummary" TEXT,
    "status" "PolicyStatus" NOT NULL DEFAULT 'DRAFT',
    "preparedById" TEXT NOT NULL,
    "approvedById" TEXT,
    "approvedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PolicyVersion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Risk" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "processId" TEXT NOT NULL,
    "category" "RiskCategory" NOT NULL,
    "hazard" TEXT NOT NULL,
    "effect" TEXT NOT NULL,
    "currentControls" TEXT,
    "severity" INTEGER NOT NULL,
    "probability" INTEGER NOT NULL,
    "detectability" INTEGER NOT NULL,
    "rpn" INTEGER NOT NULL,
    "level" "RiskLevel" NOT NULL,
    "treatment" "RiskTreatment" NOT NULL,
    "ownerId" TEXT NOT NULL,
    "status" "RiskStatus" NOT NULL DEFAULT 'OPEN',
    "reviewDate" TIMESTAMP(3),
    "closeReason" TEXT,
    "closedAt" TIMESTAMP(3),
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Risk_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RiskAssessment" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "riskId" TEXT NOT NULL,
    "kind" "AssessmentKind" NOT NULL,
    "severity" INTEGER NOT NULL,
    "probability" INTEGER NOT NULL,
    "detectability" INTEGER NOT NULL,
    "rpn" INTEGER NOT NULL,
    "level" "RiskLevel" NOT NULL,
    "rationale" TEXT NOT NULL,
    "assessedById" TEXT NOT NULL,
    "assessedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RiskAssessment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Indicator" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "objective" TEXT,
    "processId" TEXT NOT NULL,
    "standards" JSONB NOT NULL,
    "unit" TEXT NOT NULL,
    "formula" TEXT NOT NULL,
    "frequency" "IndicatorFrequency" NOT NULL,
    "direction" "IndicatorDirection" NOT NULL,
    "target" DOUBLE PRECISION NOT NULL,
    "warning" DOUBLE PRECISION,
    "source" "IndicatorSource" NOT NULL DEFAULT 'MANUAL',
    "ownerId" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Indicator_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "IndicatorMeasurement" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "indicatorId" TEXT NOT NULL,
    "period" TEXT NOT NULL,
    "value" DOUBLE PRECISION NOT NULL,
    "status" "MeasurementStatus" NOT NULL,
    "comment" TEXT,
    "recordedById" TEXT NOT NULL,
    "recordedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "IndicatorMeasurement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ManagementReview" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "periodFrom" TIMESTAMP(3) NOT NULL,
    "periodTo" TIMESTAMP(3) NOT NULL,
    "meetingDate" TIMESTAMP(3) NOT NULL,
    "participants" TEXT NOT NULL,
    "status" "ReviewStatus" NOT NULL DEFAULT 'IN_PREPARATION',
    "snapshot" JSONB,
    "inputs" JSONB NOT NULL,
    "outputs" JSONB NOT NULL,
    "preparedById" TEXT NOT NULL,
    "approvedById" TEXT,
    "approvedAt" TIMESTAMP(3),
    "returnComment" TEXT,
    "cancelReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ManagementReview_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProductReview" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "year" INTEGER NOT NULL,
    "status" "ReviewStatus" NOT NULL DEFAULT 'IN_PREPARATION',
    "snapshot" JSONB,
    "sections" JSONB NOT NULL,
    "preparedById" TEXT NOT NULL,
    "approvedById" TEXT,
    "approvedAt" TIMESTAMP(3),
    "returnComment" TEXT,
    "cancelReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ProductReview_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ContextIssue_organizationId_type_idx" ON "ContextIssue"("organizationId", "type");

-- CreateIndex
CREATE INDEX "InterestedParty_organizationId_idx" ON "InterestedParty"("organizationId");

-- CreateIndex
CREATE INDEX "PolicyVersion_organizationId_status_idx" ON "PolicyVersion"("organizationId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "PolicyVersion_organizationId_version_key" ON "PolicyVersion"("organizationId", "version");

-- CreateIndex
CREATE INDEX "Risk_organizationId_status_idx" ON "Risk"("organizationId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "Risk_organizationId_code_key" ON "Risk"("organizationId", "code");

-- CreateIndex
CREATE INDEX "RiskAssessment_organizationId_riskId_idx" ON "RiskAssessment"("organizationId", "riskId");

-- CreateIndex
CREATE INDEX "Indicator_organizationId_idx" ON "Indicator"("organizationId");

-- CreateIndex
CREATE UNIQUE INDEX "Indicator_organizationId_code_key" ON "Indicator"("organizationId", "code");

-- CreateIndex
CREATE INDEX "IndicatorMeasurement_organizationId_indicatorId_idx" ON "IndicatorMeasurement"("organizationId", "indicatorId");

-- CreateIndex
CREATE UNIQUE INDEX "IndicatorMeasurement_organizationId_indicatorId_period_key" ON "IndicatorMeasurement"("organizationId", "indicatorId", "period");

-- CreateIndex
CREATE INDEX "ManagementReview_organizationId_status_idx" ON "ManagementReview"("organizationId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "ManagementReview_organizationId_code_key" ON "ManagementReview"("organizationId", "code");

-- CreateIndex
CREATE INDEX "ProductReview_organizationId_status_idx" ON "ProductReview"("organizationId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "ProductReview_organizationId_code_key" ON "ProductReview"("organizationId", "code");

-- CreateIndex
CREATE UNIQUE INDEX "ProductReview_organizationId_productId_year_key" ON "ProductReview"("organizationId", "productId", "year");

-- AddForeignKey
ALTER TABLE "QualityAction" ADD CONSTRAINT "QualityAction_riskId_fkey" FOREIGN KEY ("riskId") REFERENCES "Risk"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "QualityAction" ADD CONSTRAINT "QualityAction_reviewId_fkey" FOREIGN KEY ("reviewId") REFERENCES "ManagementReview"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RiskAssessment" ADD CONSTRAINT "RiskAssessment_riskId_fkey" FOREIGN KEY ("riskId") REFERENCES "Risk"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "IndicatorMeasurement" ADD CONSTRAINT "IndicatorMeasurement_indicatorId_fkey" FOREIGN KEY ("indicatorId") REFERENCES "Indicator"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Integridad de datos: el historial de evaluaciones de riesgo es de solo inserción.
CREATE OR REPLACE FUNCTION risk_assessment_immutable() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'RiskAssessment es de solo inserción: % no permitido', TG_OP;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "RiskAssessment_immutable"
  BEFORE UPDATE OR DELETE ON "RiskAssessment"
  FOR EACH ROW EXECUTE FUNCTION risk_assessment_immutable();
