/*
  Warnings:

  - A unique constraint covering the columns `[type,fromQid,toQid]` on the table `RelationshipEdge` will be added. If there are existing duplicate values, this will fail.

*/
-- CreateIndex
CREATE UNIQUE INDEX "RelationshipEdge_type_fromQid_toQid_key" ON "RelationshipEdge"("type", "fromQid", "toQid");
