-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_ImportRow" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "sessionId" TEXT NOT NULL,
    "index" INTEGER NOT NULL,
    "input" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "normalizedTitle" TEXT NOT NULL,
    "platform" TEXT NOT NULL,
    "format" TEXT NOT NULL DEFAULT 'physical',
    "quantity" INTEGER NOT NULL DEFAULT 1,
    "problems" TEXT NOT NULL DEFAULT '[]',
    "dedupeKind" TEXT NOT NULL DEFAULT 'none',
    "dedupeTargetId" TEXT,
    "candidates" TEXT NOT NULL DEFAULT '[]',
    "decision" TEXT NOT NULL DEFAULT 'review',
    "holdReason" TEXT,
    "chosenIgdbId" INTEGER,
    "chosenConfidence" REAL,
    "decidedBy" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "ImportRow_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "ImportSession" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
INSERT INTO "new_ImportRow" ("candidates", "chosenConfidence", "chosenIgdbId", "createdAt", "decidedBy", "decision", "dedupeKind", "dedupeTargetId", "holdReason", "id", "index", "input", "normalizedTitle", "platform", "problems", "quantity", "sessionId", "title", "updatedAt") SELECT "candidates", "chosenConfidence", "chosenIgdbId", "createdAt", "decidedBy", "decision", "dedupeKind", "dedupeTargetId", "holdReason", "id", "index", "input", "normalizedTitle", "platform", "problems", "quantity", "sessionId", "title", "updatedAt" FROM "ImportRow";
DROP TABLE "ImportRow";
ALTER TABLE "new_ImportRow" RENAME TO "ImportRow";
CREATE INDEX "ImportRow_sessionId_decision_idx" ON "ImportRow"("sessionId", "decision");
CREATE UNIQUE INDEX "ImportRow_sessionId_index_key" ON "ImportRow"("sessionId", "index");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;
