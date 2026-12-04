-- Company: shift length and fair workweek settings
ALTER TABLE "Company" ADD COLUMN "shiftLengthRules" JSONB;
ALTER TABLE "Company" ADD COLUMN "fairWorkweekRules" JSONB;

-- Directory: weekly hour limits per employee
ALTER TABLE "Directory" ADD COLUMN "minWeeklyHours" DECIMAL(5,2);
ALTER TABLE "Directory" ADD COLUMN "maxWeeklyHours" DECIMAL(5,2);
ALTER TABLE "Directory" ADD COLUMN "preferredWeeklyHours" DECIMAL(5,2);

-- Staffing requirements: head count per job, weekday and hour
CREATE TABLE "StaffingRequirement" (
    "id" UUID NOT NULL,
    "jobId" UUID NOT NULL,
    "weekday" TEXT NOT NULL,
    "hour" INTEGER NOT NULL,
    "count" INTEGER NOT NULL,

    CONSTRAINT "StaffingRequirement_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "StaffingRequirement_jobId_weekday_hour_key" ON "StaffingRequirement"("jobId", "weekday", "hour");

ALTER TABLE "StaffingRequirement" ADD CONSTRAINT "StaffingRequirement_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "Job"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Shift shapes: Open / Mid / Close patterns
CREATE TABLE "ShiftShape" (
    "id" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "startSlot" INTEGER NOT NULL,
    "endSlot" INTEGER NOT NULL,
    "jobIds" UUID[],
    "weekdays" TEXT[],
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ShiftShape_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "ShiftShape_companyId_idx" ON "ShiftShape"("companyId");

ALTER TABLE "ShiftShape" ADD CONSTRAINT "ShiftShape_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Restaurant managers can edit staffing needs and shift shapes
UPDATE "Role"
SET "permissions" = "permissions" || '{"staffing":"edit"}'::jsonb
WHERE "name" = 'Restaurant manager';
