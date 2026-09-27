-- Introduce baby-scoped care while keeping legacy Family baby fields for old clients.
CREATE TABLE "Baby" (
    "id" TEXT NOT NULL,
    "familyId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "birthDate" TEXT NOT NULL,
    "defaultFormulaMl" INTEGER NOT NULL,
    "creationIntent" TEXT,
    "archivedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Baby_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "Family" ADD COLUMN "defaultBabyId" TEXT;
ALTER TABLE "CareItem" ADD COLUMN "babyId" TEXT;
ALTER TABLE "CareRecord" ADD COLUMN "babyId" TEXT;
ALTER TABLE "Timer" ADD COLUMN "babyId" TEXT;

-- A deterministic UUID-like id makes this backfill safe to rerun during recovery.
INSERT INTO "Baby" ("id", "familyId", "name", "birthDate", "defaultFormulaMl", "createdAt")
SELECT
  lower(substr(h, 1, 8) || '-' || substr(h, 9, 4) || '-4' || substr(h, 14, 3) || '-8' || substr(h, 18, 3) || '-' || substr(h, 21, 12)),
  "id",
  "babyName",
  "birthDate",
  "defaultFormulaMl",
  "createdAt"
FROM (
  SELECT f.*, md5(f."id" || ':baby') AS h
  FROM "Family" f
) families;

UPDATE "Family" f
SET "defaultBabyId" = b."id"
FROM "Baby" b
WHERE b."familyId" = f."id";

UPDATE "CareItem" i
SET "babyId" = f."defaultBabyId"
FROM "Family" f
WHERE i."familyId" = f."id";

UPDATE "CareRecord" r
SET "babyId" = f."defaultBabyId"
FROM "Family" f
WHERE r."familyId" = f."id";

UPDATE "Timer" t
SET "babyId" = f."defaultBabyId"
FROM "Family" f
WHERE t."familyId" = f."id";

ALTER TABLE "CareItem" ALTER COLUMN "babyId" SET NOT NULL;
ALTER TABLE "CareRecord" ALTER COLUMN "babyId" SET NOT NULL;
ALTER TABLE "Timer" ALTER COLUMN "babyId" SET NOT NULL;

DROP INDEX IF EXISTS "CareItem_familyId_category_name_key";
CREATE UNIQUE INDEX "CareItem_familyId_babyId_category_name_key"
  ON "CareItem" ("familyId", "babyId", "category", "name");
CREATE INDEX "CareItem_familyId_babyId_idx"
  ON "CareItem" ("familyId", "babyId");

DROP INDEX IF EXISTS "CareRecord_familyId_occurredAt_idx";
CREATE INDEX "CareRecord_familyId_babyId_occurredAt_idx"
  ON "CareRecord" ("familyId", "babyId", "occurredAt");

DROP INDEX IF EXISTS "Timer_one_active";
DROP INDEX IF EXISTS "Timer_familyId_status_idx";
CREATE INDEX "Timer_familyId_babyId_status_idx"
  ON "Timer" ("familyId", "babyId", "status");
CREATE UNIQUE INDEX "Timer_one_active"
  ON "Timer" ("familyId", "babyId", "type")
  WHERE "status" = 'active';

CREATE UNIQUE INDEX "Baby_creationIntent_key" ON "Baby" ("creationIntent");
CREATE INDEX "Baby_familyId_archivedAt_idx" ON "Baby" ("familyId", "archivedAt");

ALTER TABLE "Baby"
  ADD CONSTRAINT "Baby_familyId_fkey"
  FOREIGN KEY ("familyId") REFERENCES "Family"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Family"
  ADD CONSTRAINT "Family_defaultBabyId_fkey"
  FOREIGN KEY ("defaultBabyId") REFERENCES "Baby"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "CareItem"
  ADD CONSTRAINT "CareItem_babyId_fkey"
  FOREIGN KEY ("babyId") REFERENCES "Baby"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "CareRecord"
  ADD CONSTRAINT "CareRecord_babyId_fkey"
  FOREIGN KEY ("babyId") REFERENCES "Baby"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Timer"
  ADD CONSTRAINT "Timer_babyId_fkey"
  FOREIGN KEY ("babyId") REFERENCES "Baby"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
