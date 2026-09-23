-- CreateTable
CREATE TABLE "User" (
    "id" TEXT NOT NULL,
    "openid" TEXT NOT NULL,
    "phoneDigest" TEXT NOT NULL,
    "nickname" TEXT NOT NULL,
    "createdFamilyId" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Session" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "revoked" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "Session_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Family" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "babyName" TEXT NOT NULL,
    "birthDate" TEXT NOT NULL,
    "defaultFormulaMl" INTEGER NOT NULL,
    "creatorId" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "creationIntent" TEXT NOT NULL,
    "archivedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Family_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Member" (
    "id" TEXT NOT NULL,
    "familyId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "relationTag" TEXT NOT NULL DEFAULT '',
    "status" TEXT NOT NULL DEFAULT 'active',
    "subscribed" BOOLEAN NOT NULL DEFAULT false,
    "sendOutcome" TEXT NOT NULL DEFAULT 'sent',
    "joinedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Member_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OwnershipChange" (
    "id" TEXT NOT NULL,
    "familyId" TEXT NOT NULL,
    "fromUserId" TEXT NOT NULL,
    "toUserId" TEXT NOT NULL,
    "at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "OwnershipChange_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Invite" (
    "id" TEXT NOT NULL,
    "familyId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "usedBy" TEXT,
    "createdBy" TEXT NOT NULL,

    CONSTRAINT "Invite_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CareItem" (
    "id" TEXT NOT NULL,
    "familyId" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "preset" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "CareItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CareRecord" (
    "id" TEXT NOT NULL,
    "familyId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "occurredAt" TIMESTAMPTZ(3) NOT NULL,
    "startAt" TIMESTAMPTZ(3),
    "endAt" TIMESTAMPTZ(3),
    "amountMl" INTEGER,
    "temperatureC" DOUBLE PRECISION,
    "stoolAmount" TEXT,
    "rashState" TEXT,
    "itemId" TEXT,
    "note" TEXT NOT NULL DEFAULT '',
    "createdBy" TEXT NOT NULL,
    "lastModifiedBy" TEXT NOT NULL,
    "intentId" TEXT NOT NULL,
    "timerId" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,
    "deletedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CareRecord_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Timer" (
    "id" TEXT NOT NULL,
    "familyId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "startedBy" TEXT NOT NULL,
    "startedAt" TIMESTAMPTZ(3) NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'active',
    "version" INTEGER NOT NULL DEFAULT 1,
    "recordId" TEXT,

    CONSTRAINT "Timer_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Preference" (
    "id" TEXT NOT NULL,
    "familyId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "mode" TEXT NOT NULL DEFAULT 'formula_only',

    CONSTRAINT "Preference_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ReminderPlan" (
    "id" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL,
    "weekdays" INTEGER[],
    "time" TEXT NOT NULL,
    "receivers" TEXT[],

    CONSTRAINT "ReminderPlan_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ManualCheck" (
    "id" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,
    "date" TEXT NOT NULL,
    "checkedBy" TEXT NOT NULL,

    CONSTRAINT "ManualCheck_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ReminderRound" (
    "id" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,
    "date" TEXT NOT NULL,
    "receivers" TEXT[],
    "status" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "ReminderRound_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Delivery" (
    "id" TEXT NOT NULL,
    "roundId" TEXT NOT NULL,
    "memberId" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "attemptedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "Delivery_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "User_openid_key" ON "User"("openid");

-- CreateIndex
CREATE UNIQUE INDEX "User_createdFamilyId_key" ON "User"("createdFamilyId");

-- CreateIndex
CREATE UNIQUE INDEX "Session_tokenHash_key" ON "Session"("tokenHash");

-- CreateIndex
CREATE UNIQUE INDEX "Family_creationIntent_key" ON "Family"("creationIntent");

-- CreateIndex
CREATE UNIQUE INDEX "Member_familyId_userId_key" ON "Member"("familyId", "userId");

-- CreateIndex
CREATE UNIQUE INDEX "Invite_code_key" ON "Invite"("code");

-- CreateIndex
CREATE UNIQUE INDEX "CareItem_familyId_category_name_key" ON "CareItem"("familyId", "category", "name");

-- CreateIndex
CREATE UNIQUE INDEX "CareRecord_timerId_key" ON "CareRecord"("timerId");

-- CreateIndex
CREATE INDEX "CareRecord_familyId_occurredAt_idx" ON "CareRecord"("familyId", "occurredAt");

-- CreateIndex
CREATE UNIQUE INDEX "CareRecord_familyId_createdBy_intentId_key" ON "CareRecord"("familyId", "createdBy", "intentId");

-- CreateIndex
CREATE INDEX "Timer_familyId_status_idx" ON "Timer"("familyId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "Preference_familyId_userId_key" ON "Preference"("familyId", "userId");

-- CreateIndex
CREATE UNIQUE INDEX "ReminderPlan_itemId_key" ON "ReminderPlan"("itemId");

-- CreateIndex
CREATE UNIQUE INDEX "ManualCheck_itemId_date_key" ON "ManualCheck"("itemId", "date");

-- CreateIndex
CREATE UNIQUE INDEX "ReminderRound_itemId_date_key" ON "ReminderRound"("itemId", "date");

-- CreateIndex
CREATE UNIQUE INDEX "Delivery_roundId_memberId_key" ON "Delivery"("roundId", "memberId");

-- AddForeignKey
ALTER TABLE "Session" ADD CONSTRAINT "Session_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Member" ADD CONSTRAINT "Member_familyId_fkey" FOREIGN KEY ("familyId") REFERENCES "Family"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Member" ADD CONSTRAINT "Member_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OwnershipChange" ADD CONSTRAINT "OwnershipChange_familyId_fkey" FOREIGN KEY ("familyId") REFERENCES "Family"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Invite" ADD CONSTRAINT "Invite_familyId_fkey" FOREIGN KEY ("familyId") REFERENCES "Family"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CareItem" ADD CONSTRAINT "CareItem_familyId_fkey" FOREIGN KEY ("familyId") REFERENCES "Family"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CareRecord" ADD CONSTRAINT "CareRecord_familyId_fkey" FOREIGN KEY ("familyId") REFERENCES "Family"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CareRecord" ADD CONSTRAINT "CareRecord_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "CareItem"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Timer" ADD CONSTRAINT "Timer_familyId_fkey" FOREIGN KEY ("familyId") REFERENCES "Family"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Preference" ADD CONSTRAINT "Preference_familyId_fkey" FOREIGN KEY ("familyId") REFERENCES "Family"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReminderPlan" ADD CONSTRAINT "ReminderPlan_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "CareItem"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ManualCheck" ADD CONSTRAINT "ManualCheck_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "CareItem"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReminderRound" ADD CONSTRAINT "ReminderRound_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "CareItem"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Delivery" ADD CONSTRAINT "Delivery_roundId_fkey" FOREIGN KEY ("roundId") REFERENCES "ReminderRound"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- One active timer per family and kind; closed rows retain retry identity.
CREATE UNIQUE INDEX "Timer_one_active" ON "Timer" ("familyId", "type") WHERE "status" = 'active';
ALTER TABLE "CareRecord" ADD CONSTRAINT "CareRecord_stool_required" CHECK ("type" <> 'stool' OR "stoolAmount" IN ('多','一般','少') AND "stoolAmount" IS NOT NULL);
ALTER TABLE "CareRecord" ADD CONSTRAINT "CareRecord_range" CHECK ("endAt" IS NULL OR "startAt" IS NOT NULL AND "endAt" >= "startAt");
ALTER TABLE "Family" ADD CONSTRAINT "Family_owner_fk" FOREIGN KEY ("ownerId") REFERENCES "User"("id");
ALTER TABLE "Family" ADD CONSTRAINT "Family_creator_fk" FOREIGN KEY ("creatorId") REFERENCES "User"("id");
ALTER TABLE "CareRecord" ADD CONSTRAINT "CareRecord_creator_fk" FOREIGN KEY ("createdBy") REFERENCES "User"("id");
ALTER TABLE "CareRecord" ADD CONSTRAINT "CareRecord_modifier_fk" FOREIGN KEY ("lastModifiedBy") REFERENCES "User"("id");
