ALTER TYPE "RequestStatus" ADD VALUE IF NOT EXISTS 'AWAITING_TUTOR_ASSIGNMENT';
ALTER TYPE "RequestStatus" ADD VALUE IF NOT EXISTS 'TUTOR_PROPOSED';
ALTER TYPE "RequestStatus" ADD VALUE IF NOT EXISTS 'AWAITING_FAMILY_CONFIRMATION';
ALTER TYPE "RequestStatus" ADD VALUE IF NOT EXISTS 'APPROVED';
ALTER TYPE "RequestStatus" ADD VALUE IF NOT EXISTS 'PAYMENT_PENDING';
ALTER TYPE "RequestStatus" ADD VALUE IF NOT EXISTS 'CONFIRMED';

ALTER TYPE "LessonStatus" ADD VALUE IF NOT EXISTS 'CONFIRMED';
ALTER TYPE "LessonStatus" ADD VALUE IF NOT EXISTS 'MISSED';
ALTER TYPE "LessonStatus" ADD VALUE IF NOT EXISTS 'RESCHEDULED';

ALTER TABLE "Tutor"
  ADD COLUMN "profilePhotoStorageKey" TEXT,
  ADD COLUMN "teachingLanguages" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN "gradeLevels" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];

ALTER TABLE "Subject"
  ADD COLUMN "category" TEXT,
  ADD COLUMN "description" TEXT;

ALTER TABLE "TutoringRequest"
  ADD COLUMN "preferredTutorId" TEXT,
  ADD COLUMN "preferredDays" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN "preferredTime" TEXT,
  ADD COLUMN "sessionsPerWeek" INTEGER,
  ADD COLUMN "lessonDuration" INTEGER,
  ADD COLUMN "additionalRequirements" TEXT,
  ADD COLUMN "internalNotes" TEXT;

ALTER TABLE "Lesson"
  ADD COLUMN "subjectId" TEXT,
  ADD COLUMN "topicsCovered" TEXT,
  ADD COLUMN "performance" TEXT,
  ADD COLUMN "rescheduleReason" TEXT;

ALTER TABLE "ProgressReport"
  ADD COLUMN "reportingPeriod" TEXT,
  ADD COLUMN "topicsCovered" TEXT,
  ADD COLUMN "homeworkCompletion" TEXT,
  ADD COLUMN "attendanceSummary" TEXT,
  ADD COLUMN "performanceAssessment" TEXT,
  ADD COLUMN "recommendations" TEXT,
  ADD COLUMN "nextObjectives" TEXT;

ALTER TABLE "TutoringRequest"
  ADD CONSTRAINT "TutoringRequest_preferredTutorId_fkey"
  FOREIGN KEY ("preferredTutorId") REFERENCES "Tutor"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;
