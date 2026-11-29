-- CreateEnum
CREATE TYPE "AuditType" AS ENUM ('INTERNAL', 'SUPPLIER', 'AUTHORITY', 'CERTIFICATION');

-- CreateEnum
CREATE TYPE "AuditStatus" AS ENUM ('PLANNED', 'IN_PROGRESS', 'REPORTED', 'CLOSED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "ChecklistResult" AS ENUM ('COMPLIANT', 'NON_COMPLIANT', 'NOT_APPLICABLE');

-- CreateEnum
CREATE TYPE "FindingType" AS ENUM ('CRITICAL', 'MAJOR', 'MINOR', 'OBSERVATION', 'OPPORTUNITY');

-- CreateEnum
CREATE TYPE "PartnerType" AS ENUM ('SUPPLIER', 'SERVICE', 'CARRIER', 'CUSTOMER');

-- CreateEnum
CREATE TYPE "PartnerStatus" AS ENUM ('PENDING', 'APPROVED', 'CONDITIONAL', 'SUSPENDED', 'DISQUALIFIED');

-- CreateEnum
CREATE TYPE "ComplaintChannel" AS ENUM ('PHONE', 'EMAIL', 'VISIT', 'SALES_REP', 'AUTHORITY', 'OTHER');

-- CreateEnum
CREATE TYPE "ComplaintCategory" AS ENUM ('QUALITY', 'ADVERSE_EVENT', 'PACKAGING', 'DISTRIBUTION', 'SUSPECTED_COUNTERFEIT', 'OTHER');

-- CreateEnum
CREATE TYPE "ComplaintStatus" AS ENUM ('RECEIVED', 'UNDER_INVESTIGATION', 'PENDING_QA', 'CLOSED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "TrainingType" AS ENUM ('INDUCTION', 'GMP', 'BPADT', 'SOP', 'SAFETY', 'ENVIRONMENT', 'TECHNICAL', 'OTHER');

-- CreateEnum
CREATE TYPE "TrainingSessionStatus" AS ENUM ('PLANNED', 'COMPLETED', 'CANCELLED');

-- CreateTable
CREATE TABLE "Audit" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "type" "AuditType" NOT NULL,
    "title" TEXT NOT NULL,
    "scope" TEXT NOT NULL,
    "standards" JSONB NOT NULL,
    "processId" TEXT,
    "partnerId" TEXT,
    "authority" TEXT,
    "plannedDate" TIMESTAMP(3) NOT NULL,
    "leadAuditorId" TEXT NOT NULL,
    "auditTeam" TEXT,
    "status" "AuditStatus" NOT NULL DEFAULT 'PLANNED',
    "startedAt" TIMESTAMP(3),
    "performedAt" TIMESTAMP(3),
    "score" DOUBLE PRECISION,
    "conclusion" TEXT,
    "reportedAt" TIMESTAMP(3),
    "closedById" TEXT,
    "closedAt" TIMESTAMP(3),
    "cancelReason" TEXT,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Audit_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AuditChecklistItem" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "auditId" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "section" TEXT NOT NULL,
    "requirement" TEXT NOT NULL,
    "reference" TEXT,
    "result" "ChecklistResult",
    "notes" TEXT,

    CONSTRAINT "AuditChecklistItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AuditFinding" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "auditId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "type" "FindingType" NOT NULL,
    "requirement" TEXT,
    "description" TEXT NOT NULL,
    "evidence" TEXT,
    "recordedById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AuditFinding_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Partner" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "type" "PartnerType" NOT NULL,
    "category" TEXT,
    "taxId" TEXT,
    "country" TEXT,
    "contact" TEXT,
    "email" TEXT,
    "phone" TEXT,
    "critical" BOOLEAN NOT NULL DEFAULT false,
    "licenseNumber" TEXT,
    "licenseExpiry" TIMESTAMP(3),
    "status" "PartnerStatus" NOT NULL DEFAULT 'PENDING',
    "statusReason" TEXT,
    "lastScore" DOUBLE PRECISION,
    "lastEvaluatedAt" TIMESTAMP(3),
    "nextEvaluationDue" TIMESTAMP(3),
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Partner_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PartnerEvaluation" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "partnerId" TEXT NOT NULL,
    "evaluatedAt" TIMESTAMP(3) NOT NULL,
    "criteria" JSONB NOT NULL,
    "totalScore" DOUBLE PRECISION NOT NULL,
    "result" "PartnerStatus" NOT NULL,
    "comments" TEXT,
    "evaluatedById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PartnerEvaluation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Complaint" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "receivedAt" TIMESTAMP(3) NOT NULL,
    "channel" "ComplaintChannel" NOT NULL,
    "complainant" TEXT NOT NULL,
    "contact" TEXT,
    "productId" TEXT,
    "lotNumber" TEXT,
    "category" "ComplaintCategory" NOT NULL,
    "description" TEXT NOT NULL,
    "sampleReceived" BOOLEAN NOT NULL DEFAULT false,
    "status" "ComplaintStatus" NOT NULL DEFAULT 'RECEIVED',
    "classification" "Classification",
    "investigatorId" TEXT,
    "dueDate" TIMESTAMP(3),
    "investigation" TEXT,
    "rootCause" TEXT,
    "justified" BOOLEAN,
    "response" TEXT,
    "respondedAt" TIMESTAMP(3),
    "authorityReportedAt" TIMESTAMP(3),
    "deviationId" TEXT,
    "closeComment" TEXT,
    "closedAt" TIMESTAMP(3),
    "cancelReason" TEXT,
    "recordedById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Complaint_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TrainingCourse" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "type" "TrainingType" NOT NULL,
    "description" TEXT,
    "documentId" TEXT,
    "validityMonths" INTEGER,
    "passScore" DOUBLE PRECISION,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TrainingCourse_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TrainingRequirement" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "courseId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "dueDate" TIMESTAMP(3),
    "assignedById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TrainingRequirement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TrainingSession" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "courseId" TEXT NOT NULL,
    "plannedDate" TIMESTAMP(3) NOT NULL,
    "heldAt" TIMESTAMP(3),
    "trainerId" TEXT,
    "externalTrainer" TEXT,
    "durationHours" DOUBLE PRECISION NOT NULL,
    "location" TEXT,
    "status" "TrainingSessionStatus" NOT NULL DEFAULT 'PLANNED',
    "notes" TEXT,
    "completedById" TEXT,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TrainingSession_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TrainingAttendance" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "sessionId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "attended" BOOLEAN NOT NULL,
    "score" DOUBLE PRECISION,
    "passed" BOOLEAN NOT NULL,

    CONSTRAINT "TrainingAttendance_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Audit_organizationId_plannedDate_idx" ON "Audit"("organizationId", "plannedDate");

-- CreateIndex
CREATE UNIQUE INDEX "Audit_organizationId_code_key" ON "Audit"("organizationId", "code");

-- CreateIndex
CREATE INDEX "AuditChecklistItem_organizationId_auditId_idx" ON "AuditChecklistItem"("organizationId", "auditId");

-- CreateIndex
CREATE INDEX "AuditFinding_organizationId_auditId_idx" ON "AuditFinding"("organizationId", "auditId");

-- CreateIndex
CREATE UNIQUE INDEX "AuditFinding_organizationId_code_key" ON "AuditFinding"("organizationId", "code");

-- CreateIndex
CREATE INDEX "Partner_organizationId_type_idx" ON "Partner"("organizationId", "type");

-- CreateIndex
CREATE UNIQUE INDEX "Partner_organizationId_code_key" ON "Partner"("organizationId", "code");

-- CreateIndex
CREATE INDEX "PartnerEvaluation_organizationId_partnerId_idx" ON "PartnerEvaluation"("organizationId", "partnerId");

-- CreateIndex
CREATE INDEX "Complaint_organizationId_status_idx" ON "Complaint"("organizationId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "Complaint_organizationId_code_key" ON "Complaint"("organizationId", "code");

-- CreateIndex
CREATE INDEX "TrainingCourse_organizationId_idx" ON "TrainingCourse"("organizationId");

-- CreateIndex
CREATE UNIQUE INDEX "TrainingCourse_organizationId_code_key" ON "TrainingCourse"("organizationId", "code");

-- CreateIndex
CREATE INDEX "TrainingRequirement_organizationId_userId_idx" ON "TrainingRequirement"("organizationId", "userId");

-- CreateIndex
CREATE UNIQUE INDEX "TrainingRequirement_organizationId_courseId_userId_key" ON "TrainingRequirement"("organizationId", "courseId", "userId");

-- CreateIndex
CREATE INDEX "TrainingSession_organizationId_plannedDate_idx" ON "TrainingSession"("organizationId", "plannedDate");

-- CreateIndex
CREATE UNIQUE INDEX "TrainingSession_organizationId_code_key" ON "TrainingSession"("organizationId", "code");

-- CreateIndex
CREATE INDEX "TrainingAttendance_organizationId_userId_idx" ON "TrainingAttendance"("organizationId", "userId");

-- CreateIndex
CREATE UNIQUE INDEX "TrainingAttendance_organizationId_sessionId_userId_key" ON "TrainingAttendance"("organizationId", "sessionId", "userId");

-- AddForeignKey
ALTER TABLE "AuditChecklistItem" ADD CONSTRAINT "AuditChecklistItem_auditId_fkey" FOREIGN KEY ("auditId") REFERENCES "Audit"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AuditFinding" ADD CONSTRAINT "AuditFinding_auditId_fkey" FOREIGN KEY ("auditId") REFERENCES "Audit"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PartnerEvaluation" ADD CONSTRAINT "PartnerEvaluation_partnerId_fkey" FOREIGN KEY ("partnerId") REFERENCES "Partner"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TrainingRequirement" ADD CONSTRAINT "TrainingRequirement_courseId_fkey" FOREIGN KEY ("courseId") REFERENCES "TrainingCourse"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TrainingSession" ADD CONSTRAINT "TrainingSession_courseId_fkey" FOREIGN KEY ("courseId") REFERENCES "TrainingCourse"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TrainingAttendance" ADD CONSTRAINT "TrainingAttendance_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "TrainingSession"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

