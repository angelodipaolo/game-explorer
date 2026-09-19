-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_OwnedGame" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "title" TEXT NOT NULL,
    "normalizedTitle" TEXT NOT NULL,
    "platform" TEXT NOT NULL,
    "format" TEXT NOT NULL DEFAULT 'physical',
    "quantity" INTEGER NOT NULL DEFAULT 1,
    "completeness" TEXT,
    "condition" TEXT,
    "notes" TEXT,
    "catalogGameId" INTEGER,
    "matchConfidence" REAL,
    "matchSource" TEXT,
    "importBatchId" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "OwnedGame_catalogGameId_fkey" FOREIGN KEY ("catalogGameId") REFERENCES "CatalogGame" ("igdbId") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "OwnedGame_importBatchId_fkey" FOREIGN KEY ("importBatchId") REFERENCES "ImportBatch" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);
INSERT INTO "new_OwnedGame" ("catalogGameId", "completeness", "condition", "createdAt", "id", "importBatchId", "matchConfidence", "matchSource", "normalizedTitle", "notes", "platform", "quantity", "title", "updatedAt") SELECT "catalogGameId", "completeness", "condition", "createdAt", "id", "importBatchId", "matchConfidence", "matchSource", "normalizedTitle", "notes", "platform", "quantity", "title", "updatedAt" FROM "OwnedGame";
DROP TABLE "OwnedGame";
ALTER TABLE "new_OwnedGame" RENAME TO "OwnedGame";
CREATE INDEX "OwnedGame_platform_idx" ON "OwnedGame"("platform");
CREATE INDEX "OwnedGame_format_idx" ON "OwnedGame"("format");
CREATE INDEX "OwnedGame_catalogGameId_idx" ON "OwnedGame"("catalogGameId");
CREATE INDEX "OwnedGame_importBatchId_idx" ON "OwnedGame"("importBatchId");
CREATE UNIQUE INDEX "OwnedGame_normalizedTitle_platform_format_key" ON "OwnedGame"("normalizedTitle", "platform", "format");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;
