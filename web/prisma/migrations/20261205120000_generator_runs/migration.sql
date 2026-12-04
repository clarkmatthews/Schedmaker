-- Company: switch for the Claude-powered request box and explanations
ALTER TABLE "Company" ADD COLUMN "aiEnabled" BOOLEAN NOT NULL DEFAULT false;

-- One schedule generator run per press of Generate week
CREATE TABLE "ScheduleRun" (
    "id" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "teamId" UUID NOT NULL,
    "weekStartKey" TEXT NOT NULL,
    "createdById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "status" TEXT NOT NULL,
    "summary" JSONB NOT NULL,
    "facts" JSONB NOT NULL,

    CONSTRAINT "ScheduleRun_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "ScheduleRun_companyId_teamId_weekStartKey_idx" ON "ScheduleRun"("companyId", "teamId", "weekStartKey");

ALTER TABLE "ScheduleRun" ADD CONSTRAINT "ScheduleRun_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Generated drafts point at their run
ALTER TABLE "Shift" ADD COLUMN "generatedRunId" UUID;

ALTER TABLE "Shift" ADD CONSTRAINT "Shift_generatedRunId_fkey" FOREIGN KEY ("generatedRunId") REFERENCES "ScheduleRun"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Confirmed scheduling requests
CREATE TABLE "ScheduleRequest" (
    "id" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "teamId" UUID,
    "userId" UUID,
    "jobId" UUID,
    "kind" TEXT NOT NULL,
    "params" JSONB NOT NULL,
    "startDate" DATE NOT NULL,
    "endDate" DATE NOT NULL,
    "sourceText" TEXT NOT NULL DEFAULT '',
    "summary" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ScheduleRequest_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "ScheduleRequest_companyId_active_idx" ON "ScheduleRequest"("companyId", "active");

ALTER TABLE "ScheduleRequest" ADD CONSTRAINT "ScheduleRequest_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;
