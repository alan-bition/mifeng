BEGIN;
LOCK TABLE "User" IN ACCESS EXCLUSIVE MODE;
CREATE SEQUENCE "User_nicknameNumber_seq";
ALTER TABLE "User" ADD COLUMN "nicknameNumber" INTEGER,
  ADD COLUMN "nicknameCustomized" BOOLEAN NOT NULL DEFAULT false;
WITH numbered AS (
 SELECT "id", row_number() OVER (ORDER BY "createdAt", "id")::integer AS number FROM "User"
) UPDATE "User" SET "nicknameNumber" = numbered.number FROM numbered WHERE "User"."id" = numbered."id";
SELECT setval('"User_nicknameNumber_seq"', COALESCE(MAX("nicknameNumber"), 0) + 1, false) FROM "User";
ALTER SEQUENCE "User_nicknameNumber_seq" OWNED BY "User"."nicknameNumber";
ALTER TABLE "User" ALTER COLUMN "nicknameNumber" SET NOT NULL,
 ALTER COLUMN "nicknameNumber" SET DEFAULT nextval('"User_nicknameNumber_seq"');
CREATE UNIQUE INDEX "User_nicknameNumber_key" ON "User"("nicknameNumber");
UPDATE "User" SET "nicknameCustomized" = true WHERE btrim("nickname") NOT IN ('', '微信用户');
UPDATE "User" SET "nickname" = '勤劳蜜蜂' || "nicknameNumber"::text WHERE NOT "nicknameCustomized";
COMMIT;
