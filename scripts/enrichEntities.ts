import pLimit from "p-limit";
import { EdgeType, Prisma } from "@prisma/client";
import { prisma } from "./prisma";
import { chunk } from "./http";
import { CONFIG } from "./config";
import { wbGetEntities, commonsFileUrl } from "./wikidataApi";

const REL_MAP: Record<string, EdgeType> = {
  P22: EdgeType.FATHER,   // father
  P25: EdgeType.MOTHER,   // mother
  P40: EdgeType.CHILD,    // child
  P26: EdgeType.SPOUSE,   // spouse
  P3373: EdgeType.SIBLING // sibling
};

type WikidataStatement = {
  mainsnak?: {
    datavalue?: {
      value?: unknown;
    };
  };
};

type WikidataEntity = {
  missing?: boolean;
  labels?: { en?: { value?: string } };
  descriptions?: { en?: { value?: string } };
  sitelinks?: { enwiki?: { title?: string } };
  claims?: Record<string, WikidataStatement[]>;
};

type WbGetEntitiesResponse = {
  entities?: Record<string, WikidataEntity>;
};

function getClaimQids(entity: WikidataEntity, pid: string): string[] {
  const claims = entity.claims?.[pid];
  if (!Array.isArray(claims)) return [];
  const out: string[] = [];

  for (const c of claims) {
    const dv = c?.mainsnak?.datavalue?.value;
    if (typeof dv === "object" && dv) {
      const v = dv as { "entity-type"?: unknown; id?: unknown };
      if (v["entity-type"] === "item" && typeof v.id === "string") out.push(v.id);
    }
  }
  return out;
}

function getClaimCommonsFilename(entity: WikidataEntity, pid: string): string | null {
  const claims = entity.claims?.[pid];
  if (!Array.isArray(claims) || claims.length === 0) return null;
  const dv = claims[0]?.mainsnak?.datavalue?.value;
  return typeof dv === "string" ? dv : null;
}

async function processBatch(ids: string[], progress: { done: number; total: number }) {
  const payload = (await wbGetEntities(ids)) as WbGetEntitiesResponse;
  const entities = payload.entities ?? {};

  for (const qid of ids) {
    const e = entities[qid];
    if (!e || e.missing) continue;

    const label: string | null = e.labels?.en?.value ?? null;
    const description: string | null = e.descriptions?.en?.value ?? null;

    const enwikiTitle: string | null = e.sitelinks?.enwiki?.title ?? null;
    const wikiUrlEn = enwikiTitle
      ? `https://en.wikipedia.org/wiki/${encodeURIComponent(enwikiTitle.replace(/ /g, "_"))}`
      : null;

    const imageCommons = getClaimCommonsFilename(e, "P18");
    const imageUrl = imageCommons ? commonsFileUrl(imageCommons) : null;

    const abilityQids = getClaimQids(e, "P2563");

    // Update the existing roster entity
    await prisma.mythEntity.update({
      where: { qid },
      data: {
        label: label ?? undefined,
        description: description ?? undefined,
        wikiTitleEn: enwikiTitle,
        wikiUrlEn,
        imageCommons,
        imageUrl,
        claimsJson: e.claims ? (e.claims as Prisma.InputJsonValue) : Prisma.DbNull,
        lastFetchedAt: new Date(),
      },
    });

    // Ability tags + links
    for (const aqid of abilityQids) {
      await prisma.abilityTag.upsert({
        where: { id: aqid },
        update: {},
        create: { id: aqid, label: "(pending label)", source: "Wikidata:P2563" },
      });

      await prisma.entityAbility.upsert({
        where: { entityQid_abilityId: { entityQid: qid, abilityId: aqid } },
        update: {},
        create: { entityQid: qid, abilityId: aqid, confidence: 1.0, evidence: "wikidata:P2563" },
      });
    }

    // Relationship edges
    for (const [pid, edgeType] of Object.entries(REL_MAP)) {
      const relQids = getClaimQids(e, pid);

      for (const toQid of relQids) {
        // Ensure target exists (stub ok)
        await prisma.mythEntity.upsert({
          where: { qid: toQid },
          update: {},
          create: { qid: toQid, label: toQid, kind: "OTHER" },
        });

        // Requires @@unique([type, fromQid, toQid]) in schema + prisma generate
        await prisma.relationshipEdge.upsert({
          where: { type_fromQid_toQid: { type: edgeType, fromQid: qid, toQid } },
          update: { propertyPid: pid, evidence: `wikidata:${pid}` },
          create: { type: edgeType, fromQid: qid, toQid, propertyPid: pid, evidence: `wikidata:${pid}` },
        });
      }
    }
  }

  progress.done += ids.length;
  process.stdout.write(`\rEnriched ~${progress.done}/${progress.total}`);
}

async function main() {
  const targets = await prisma.mythEntity.findMany({
    where: { lastFetchedAt: null },
    select: { qid: true },
    take: 50000,
    orderBy: { qid: "asc" },
  });

  console.log(`Enrich targets: ${targets.length}`);

  const batches = chunk(targets.map((t) => t.qid), CONFIG.enrichBatchSize);
  const limit = pLimit(CONFIG.enrichConcurrency);

  const progress = { done: 0, total: targets.length };

  // Correct p-limit usage: schedule tasks via limit(() => task) and await all
  await Promise.all(
    batches.map((ids) => limit(() => processBatch(ids, progress)))
  );

  console.log("\nEnrichment complete.");
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
