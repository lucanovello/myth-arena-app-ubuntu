-- CreateEnum
CREATE TYPE "EntityKind" AS ENUM ('CREATURE', 'DEITY', 'HERO', 'SPIRIT', 'MONSTER', 'OTHER');

-- CreateEnum
CREATE TYPE "EdgeType" AS ENUM ('FATHER', 'MOTHER', 'CHILD', 'SIBLING', 'SPOUSE', 'ENEMY', 'ALLY', 'RELATED');

-- CreateTable
CREATE TABLE "Mythology" (
    "qid" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "description" TEXT,
    "sitelinks" INTEGER,
    "isMajor" BOOLEAN NOT NULL DEFAULT false,
    "rosterCursorQid" TEXT,
    "rosterDoneAt" TIMESTAMP(3),

    CONSTRAINT "Mythology_pkey" PRIMARY KEY ("qid")
);

-- CreateTable
CREATE TABLE "MythEntity" (
    "qid" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "description" TEXT,
    "kind" "EntityKind" NOT NULL DEFAULT 'OTHER',
    "instanceOfQids" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "instanceOfLabels" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "wikiTitleEn" TEXT,
    "wikiUrlEn" TEXT,
    "imageCommons" TEXT,
    "imageUrl" TEXT,
    "claimsJson" JSONB,
    "lastFetchedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MythEntity_pkey" PRIMARY KEY ("qid")
);

-- CreateTable
CREATE TABLE "EntityMythology" (
    "entityQid" TEXT NOT NULL,
    "mythologyQid" TEXT NOT NULL,
    "source" TEXT,

    CONSTRAINT "EntityMythology_pkey" PRIMARY KEY ("entityQid","mythologyQid")
);

-- CreateTable
CREATE TABLE "AbilityTag" (
    "id" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "description" TEXT,

    CONSTRAINT "AbilityTag_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EntityAbility" (
    "entityQid" TEXT NOT NULL,
    "abilityId" TEXT NOT NULL,
    "confidence" DOUBLE PRECISION NOT NULL DEFAULT 1.0,
    "evidence" TEXT,

    CONSTRAINT "EntityAbility_pkey" PRIMARY KEY ("entityQid","abilityId")
);

-- CreateTable
CREATE TABLE "RelationshipEdge" (
    "id" TEXT NOT NULL,
    "type" "EdgeType" NOT NULL,
    "propertyPid" TEXT,
    "fromQid" TEXT NOT NULL,
    "toQid" TEXT NOT NULL,
    "evidence" TEXT,

    CONSTRAINT "RelationshipEdge_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DerivedStats" (
    "entityQid" TEXT NOT NULL,
    "strength" INTEGER NOT NULL DEFAULT 0,
    "stamina" INTEGER NOT NULL DEFAULT 0,
    "speed" INTEGER NOT NULL DEFAULT 0,
    "durability" INTEGER NOT NULL DEFAULT 0,
    "magic" INTEGER NOT NULL DEFAULT 0,
    "trickery" INTEGER NOT NULL DEFAULT 0,
    "rationale" JSONB,

    CONSTRAINT "DerivedStats_pkey" PRIMARY KEY ("entityQid")
);

-- AddForeignKey
ALTER TABLE "EntityMythology" ADD CONSTRAINT "EntityMythology_entityQid_fkey" FOREIGN KEY ("entityQid") REFERENCES "MythEntity"("qid") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EntityMythology" ADD CONSTRAINT "EntityMythology_mythologyQid_fkey" FOREIGN KEY ("mythologyQid") REFERENCES "Mythology"("qid") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EntityAbility" ADD CONSTRAINT "EntityAbility_entityQid_fkey" FOREIGN KEY ("entityQid") REFERENCES "MythEntity"("qid") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EntityAbility" ADD CONSTRAINT "EntityAbility_abilityId_fkey" FOREIGN KEY ("abilityId") REFERENCES "AbilityTag"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RelationshipEdge" ADD CONSTRAINT "RelationshipEdge_fromQid_fkey" FOREIGN KEY ("fromQid") REFERENCES "MythEntity"("qid") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RelationshipEdge" ADD CONSTRAINT "RelationshipEdge_toQid_fkey" FOREIGN KEY ("toQid") REFERENCES "MythEntity"("qid") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DerivedStats" ADD CONSTRAINT "DerivedStats_entityQid_fkey" FOREIGN KEY ("entityQid") REFERENCES "MythEntity"("qid") ON DELETE RESTRICT ON UPDATE CASCADE;
