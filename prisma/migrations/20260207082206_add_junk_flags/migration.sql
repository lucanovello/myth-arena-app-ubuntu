-- AlterTable
ALTER TABLE "MythEntity" ADD COLUMN     "isJunk" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "junkReason" TEXT;

-- CreateIndex
CREATE INDEX "MythEntity_isJunk_idx" ON "MythEntity"("isJunk");

-- CreateIndex
CREATE INDEX "MythEntity_kind_idx" ON "MythEntity"("kind");
