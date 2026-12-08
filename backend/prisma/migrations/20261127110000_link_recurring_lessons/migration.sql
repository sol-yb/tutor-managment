ALTER TABLE "Lesson"
ADD COLUMN "seriesId" TEXT;

CREATE INDEX "Lesson_seriesId_idx"
ON "Lesson"("seriesId");

ALTER TABLE "Lesson"
ADD CONSTRAINT "Lesson_seriesId_fkey"
FOREIGN KEY ("seriesId") REFERENCES "LessonSeries"("id")
ON DELETE SET NULL ON UPDATE CASCADE;
