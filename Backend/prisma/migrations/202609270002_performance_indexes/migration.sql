-- Indexes for the authenticated family, baby and retention queries used by the client.
CREATE INDEX "Session_expiresAt_revoked_idx"
  ON "Session" ("expiresAt", "revoked");
CREATE INDEX "Member_userId_status_idx"
  ON "Member" ("userId", "status");
CREATE INDEX "Member_familyId_status_idx"
  ON "Member" ("familyId", "status");
CREATE INDEX "Invite_familyId_status_expiresAt_idx"
  ON "Invite" ("familyId", "status", "expiresAt");
CREATE INDEX "CareRecord_familyId_babyId_deletedAt_occurredAt_idx"
  ON "CareRecord" ("familyId", "babyId", "deletedAt", "occurredAt");
