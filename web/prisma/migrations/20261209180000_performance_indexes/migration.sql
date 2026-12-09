-- Indexes for the queries the app runs most, and for foreign keys that
-- Postgres would otherwise scan whole tables for when a row is deleted.

-- One person's shifts in a date range (overtime, overlaps, calendar feed,
-- swaps, generator). Replaces the single-column userId index.
CREATE INDEX "Shift_userId_start_idx" ON "Shift"("userId", "start");
DROP INDEX "Shift_userId_idx";

-- Foreign keys cleared or cascaded on delete.
CREATE INDEX "Shift_generatedRunId_idx" ON "Shift"("generatedRunId");
CREATE INDEX "ShiftSwapClaim_offerId_idx" ON "ShiftSwapClaim"("offerId");
CREATE INDEX "BreakCoverage_coveringUserId_idx" ON "BreakCoverage"("coveringUserId");
CREATE INDEX "AgentConnection_clientId_idx" ON "AgentConnection"("clientId");
CREATE INDEX "AgentActionLog_userId_idx" ON "AgentActionLog"("userId");
CREATE INDEX "AuditLog_actorId_idx" ON "AuditLog"("actorId");
CREATE INDEX "EmailToken_userId_idx" ON "EmailToken"("userId");

-- The daily cleanup deletes by these dates.
CREATE INDEX "AuthRateLimit_resetAt_idx" ON "AuthRateLimit"("resetAt");
CREATE INDEX "EmailToken_expiresAt_idx" ON "EmailToken"("expiresAt");
CREATE INDEX "OAuthToken_expiresAt_idx" ON "OAuthToken"("expiresAt");
CREATE INDEX "AgentActionLog_startedAt_idx" ON "AgentActionLog"("startedAt");
