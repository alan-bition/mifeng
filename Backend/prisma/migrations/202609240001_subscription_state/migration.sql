ALTER TABLE "Member"
ADD COLUMN "subscriptionGrantedAt" TIMESTAMPTZ(3),
ADD COLUMN "subscriptionConsumedAt" TIMESTAMPTZ(3);
