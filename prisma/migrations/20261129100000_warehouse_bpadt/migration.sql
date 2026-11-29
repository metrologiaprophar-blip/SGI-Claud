-- CreateEnum
CREATE TYPE "StorageAreaType" AS ENUM ('AMBIENT', 'CONTROLLED', 'COLD', 'FREEZER', 'QUARANTINE', 'REJECTED', 'RETURNS');

-- CreateEnum
CREATE TYPE "ReadingSource" AS ENUM ('MANUAL', 'DATALOGGER');

-- CreateEnum
CREATE TYPE "ExcursionStatus" AS ENUM ('OPEN', 'CLOSED');

-- CreateEnum
CREATE TYPE "ExcursionDecision" AS ENUM ('NO_IMPACT', 'RELEASE_JUSTIFIED', 'QUARANTINE', 'REJECT');

-- CreateEnum
CREATE TYPE "LotStatus" AS ENUM ('QUARANTINE', 'RELEASED', 'REJECTED', 'RECALLED');

-- CreateEnum
CREATE TYPE "ReceiptSource" AS ENUM ('SUPPLIER', 'PRODUCTION', 'TRANSFER');

-- CreateEnum
CREATE TYPE "ReceiptStatus" AS ENUM ('QUARANTINE', 'RELEASED', 'REJECTED');

-- CreateEnum
CREATE TYPE "ShipmentStatus" AS ENUM ('SHIPPED', 'DELIVERED', 'INCIDENT');

-- CreateEnum
CREATE TYPE "ReturnStatus" AS ENUM ('QUARANTINE', 'RESTOCKED', 'DESTROYED', 'INVESTIGATION');

-- CreateEnum
CREATE TYPE "RecallType" AS ENUM ('REAL', 'MOCK');

-- CreateEnum
CREATE TYPE "RecallClass" AS ENUM ('CLASS_I', 'CLASS_II', 'CLASS_III');

-- CreateEnum
CREATE TYPE "RecallStatus" AS ENUM ('OPEN', 'CLOSED');

-- CreateTable
CREATE TABLE "StorageArea" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "type" "StorageAreaType" NOT NULL,
    "location" TEXT,
    "tempMin" DOUBLE PRECISION,
    "tempMax" DOUBLE PRECISION,
    "humidityMin" DOUBLE PRECISION,
    "humidityMax" DOUBLE PRECISION,
    "sensorEquipmentId" TEXT,
    "responsibleId" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StorageArea_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EnvironmentalReading" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "areaId" TEXT NOT NULL,
    "readAt" TIMESTAMP(3) NOT NULL,
    "temperature" DOUBLE PRECISION,
    "humidity" DOUBLE PRECISION,
    "source" "ReadingSource" NOT NULL,
    "outOfRange" BOOLEAN NOT NULL,
    "sensorCalibrationValid" BOOLEAN,
    "excursionId" TEXT,
    "recordedById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EnvironmentalReading_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Excursion" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "areaId" TEXT NOT NULL,
    "startAt" TIMESTAMP(3) NOT NULL,
    "endAt" TIMESTAMP(3),
    "minTemperature" DOUBLE PRECISION,
    "maxTemperature" DOUBLE PRECISION,
    "minHumidity" DOUBLE PRECISION,
    "maxHumidity" DOUBLE PRECISION,
    "readingsCount" INTEGER NOT NULL DEFAULT 0,
    "status" "ExcursionStatus" NOT NULL DEFAULT 'OPEN',
    "productImpact" TEXT,
    "affectedLots" TEXT,
    "decision" "ExcursionDecision",
    "assessedById" TEXT,
    "assessedAt" TIMESTAMP(3),
    "deviationId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Excursion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Product" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "presentation" TEXT,
    "storageCondition" TEXT,
    "requiresColdChain" BOOLEAN NOT NULL DEFAULT false,
    "sanitaryRegistration" TEXT,
    "registrationExpiry" TIMESTAMP(3),
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Product_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Lot" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "lotNumber" TEXT NOT NULL,
    "expiryDate" TIMESTAMP(3) NOT NULL,
    "manufacturingDate" TIMESTAMP(3),
    "status" "LotStatus" NOT NULL DEFAULT 'QUARANTINE',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Lot_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Receipt" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "source" "ReceiptSource" NOT NULL,
    "supplier" TEXT,
    "lotId" TEXT NOT NULL,
    "quantity" DOUBLE PRECISION NOT NULL,
    "unit" TEXT NOT NULL,
    "receivedAt" TIMESTAMP(3) NOT NULL,
    "areaId" TEXT,
    "arrivalTemperature" DOUBLE PRECISION,
    "coldChainOk" BOOLEAN,
    "packagingOk" BOOLEAN NOT NULL,
    "documentationOk" BOOLEAN NOT NULL,
    "observations" TEXT,
    "status" "ReceiptStatus" NOT NULL DEFAULT 'QUARANTINE',
    "decidedById" TEXT,
    "decidedAt" TIMESTAMP(3),
    "decisionComment" TEXT,
    "recordedById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Receipt_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Shipment" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "customer" TEXT NOT NULL,
    "destination" TEXT NOT NULL,
    "carrier" TEXT NOT NULL,
    "requiresColdChain" BOOLEAN NOT NULL DEFAULT false,
    "shippedAt" TIMESTAMP(3) NOT NULL,
    "fefoJustification" TEXT,
    "status" "ShipmentStatus" NOT NULL DEFAULT 'SHIPPED',
    "deliveredAt" TIMESTAMP(3),
    "deliveryTemperatureOk" BOOLEAN,
    "deliveryNotes" TEXT,
    "recordedById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Shipment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ShipmentLine" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "shipmentId" TEXT NOT NULL,
    "lotId" TEXT NOT NULL,
    "quantity" DOUBLE PRECISION NOT NULL,
    "unit" TEXT NOT NULL,

    CONSTRAINT "ShipmentLine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProductReturn" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "customer" TEXT NOT NULL,
    "lotId" TEXT NOT NULL,
    "quantity" DOUBLE PRECISION NOT NULL,
    "unit" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "receivedAt" TIMESTAMP(3) NOT NULL,
    "conditionOk" BOOLEAN NOT NULL,
    "temperatureOk" BOOLEAN,
    "status" "ReturnStatus" NOT NULL DEFAULT 'QUARANTINE',
    "decisionComment" TEXT,
    "decidedById" TEXT,
    "decidedAt" TIMESTAMP(3),
    "recordedById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ProductReturn_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Recall" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "type" "RecallType" NOT NULL,
    "lotId" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "classification" "RecallClass" NOT NULL,
    "startedAt" TIMESTAMP(3) NOT NULL,
    "coordinatorId" TEXT NOT NULL,
    "authorityNotifiedAt" TIMESTAMP(3),
    "status" "RecallStatus" NOT NULL DEFAULT 'OPEN',
    "scopeIdentifiedAt" TIMESTAMP(3),
    "closedAt" TIMESTAMP(3),
    "conclusion" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Recall_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RecallLine" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "recallId" TEXT NOT NULL,
    "shipmentLineId" TEXT NOT NULL,
    "customer" TEXT NOT NULL,
    "quantityShipped" DOUBLE PRECISION NOT NULL,
    "quantityRecovered" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "notifiedAt" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RecallLine_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "StorageArea_organizationId_idx" ON "StorageArea"("organizationId");

-- CreateIndex
CREATE UNIQUE INDEX "StorageArea_organizationId_code_key" ON "StorageArea"("organizationId", "code");

-- CreateIndex
CREATE INDEX "EnvironmentalReading_organizationId_areaId_readAt_idx" ON "EnvironmentalReading"("organizationId", "areaId", "readAt");

-- CreateIndex
CREATE INDEX "Excursion_organizationId_status_idx" ON "Excursion"("organizationId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "Excursion_organizationId_code_key" ON "Excursion"("organizationId", "code");

-- CreateIndex
CREATE INDEX "Product_organizationId_idx" ON "Product"("organizationId");

-- CreateIndex
CREATE UNIQUE INDEX "Product_organizationId_code_key" ON "Product"("organizationId", "code");

-- CreateIndex
CREATE INDEX "Lot_organizationId_status_idx" ON "Lot"("organizationId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "Lot_organizationId_productId_lotNumber_key" ON "Lot"("organizationId", "productId", "lotNumber");

-- CreateIndex
CREATE INDEX "Receipt_organizationId_status_idx" ON "Receipt"("organizationId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "Receipt_organizationId_code_key" ON "Receipt"("organizationId", "code");

-- CreateIndex
CREATE INDEX "Shipment_organizationId_shippedAt_idx" ON "Shipment"("organizationId", "shippedAt");

-- CreateIndex
CREATE UNIQUE INDEX "Shipment_organizationId_code_key" ON "Shipment"("organizationId", "code");

-- CreateIndex
CREATE INDEX "ShipmentLine_organizationId_lotId_idx" ON "ShipmentLine"("organizationId", "lotId");

-- CreateIndex
CREATE INDEX "ProductReturn_organizationId_status_idx" ON "ProductReturn"("organizationId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "ProductReturn_organizationId_code_key" ON "ProductReturn"("organizationId", "code");

-- CreateIndex
CREATE INDEX "Recall_organizationId_status_idx" ON "Recall"("organizationId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "Recall_organizationId_code_key" ON "Recall"("organizationId", "code");

-- CreateIndex
CREATE INDEX "RecallLine_organizationId_recallId_idx" ON "RecallLine"("organizationId", "recallId");

-- AddForeignKey
ALTER TABLE "EnvironmentalReading" ADD CONSTRAINT "EnvironmentalReading_areaId_fkey" FOREIGN KEY ("areaId") REFERENCES "StorageArea"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Excursion" ADD CONSTRAINT "Excursion_areaId_fkey" FOREIGN KEY ("areaId") REFERENCES "StorageArea"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Lot" ADD CONSTRAINT "Lot_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Receipt" ADD CONSTRAINT "Receipt_lotId_fkey" FOREIGN KEY ("lotId") REFERENCES "Lot"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ShipmentLine" ADD CONSTRAINT "ShipmentLine_shipmentId_fkey" FOREIGN KEY ("shipmentId") REFERENCES "Shipment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ShipmentLine" ADD CONSTRAINT "ShipmentLine_lotId_fkey" FOREIGN KEY ("lotId") REFERENCES "Lot"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductReturn" ADD CONSTRAINT "ProductReturn_lotId_fkey" FOREIGN KEY ("lotId") REFERENCES "Lot"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Recall" ADD CONSTRAINT "Recall_lotId_fkey" FOREIGN KEY ("lotId") REFERENCES "Lot"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RecallLine" ADD CONSTRAINT "RecallLine_recallId_fkey" FOREIGN KEY ("recallId") REFERENCES "Recall"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RecallLine" ADD CONSTRAINT "RecallLine_shipmentLineId_fkey" FOREIGN KEY ("shipmentLineId") REFERENCES "ShipmentLine"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Integridad de datos BPADT: las lecturas ambientales son registros originales de solo inserción.
CREATE OR REPLACE FUNCTION environmental_reading_immutable() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'EnvironmentalReading es de solo inserción: DELETE no permitido';
  END IF;
  -- Solo se permite vincular la lectura a su excursión; los valores medidos no cambian.
  IF NEW."readAt" IS DISTINCT FROM OLD."readAt" OR NEW."temperature" IS DISTINCT FROM OLD."temperature"
     OR NEW."humidity" IS DISTINCT FROM OLD."humidity" OR NEW."areaId" IS DISTINCT FROM OLD."areaId" THEN
    RAISE EXCEPTION 'EnvironmentalReading: los valores medidos no se pueden modificar';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "EnvironmentalReading_immutable"
  BEFORE UPDATE OR DELETE ON "EnvironmentalReading"
  FOR EACH ROW EXECUTE FUNCTION environmental_reading_immutable();
