ALTER TABLE "TutorEarning"
ADD COLUMN "paymentId" TEXT;

ALTER TABLE "TutorPayout"
ADD COLUMN "payoutReference" TEXT;

CREATE UNIQUE INDEX "TutorEarning_paymentId_key"
ON "TutorEarning"("paymentId");

ALTER TABLE "TutorEarning"
ADD CONSTRAINT "TutorEarning_paymentId_fkey"
FOREIGN KEY ("paymentId") REFERENCES "Payment"("id")
ON DELETE SET NULL ON UPDATE CASCADE;
