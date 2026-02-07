import { EntityKind, Prisma } from "@prisma/client";
import { prisma } from "./prisma";
import { chunk } from "./http";
import { wbGetEntities } from "./wikidataApi";

type WikidataStatement = {
  mainsnak?: {
    datavalue?: {
      value?: unknown;
    };
  };
};

type ClaimsJson = Record<string, unknown>;

type WikidataEntity = {
  missing?: boolean;
  labels?: { en?: { value?: string } };
};

type WbGetEntitiesResponse = {
  entities?: Record<string, WikidataEntity>;
};

const QID_HUMAN = "Q5";
const QID_DEITY = "Q22989102";
const QID_FICTIONAL_CHARACTER = "Q95074";

type JunkCheck = { isJunk: boolean; reason: string | null };

function extractItemQidsFromClaims(claims: ClaimsJson, pid: string): string[] {
  const arr = claims[pid];
  if (!Array.isArray(arr)) return [];

  const out: string[] = [];
  for (const stmtUnknown of arr as unknown[]) {
    const stmt = stmtUnknown as WikidataStatement;
    const dv = stmt.mainsnak?.datavalue?.value;
    if (typeof dv === "object" && dv) {
      const id = (dv as { id?: unknown }).id;
      if (typeof id === "string" && id.startsWith("Q")) out.push(id);
    }
  }
  return [...new Set(out)];
}

function hasAnyQid(p31Qids: string[], qids: string[]) {
  const set = new Set(p31Qids);
  return qids.some((q) => set.has(q));
}

function looksLikeJunk(p31Qids: string[], instanceLabels: string[]): JunkCheck {
  // If Wikidata says it's explicitly character-like, do not junk it.
  if (hasAnyQid(p31Qids, [QID_DEITY, QID_HUMAN, QID_FICTIONAL_CHARACTER])) {
    return { isJunk: false, reason: null };
  }

  const s = instanceLabels.join(" ").toLowerCase();
  if (/(mountain|river|lake|sea|ocean|island|continent|country|city|town|village|region|valley|cave|temple|palace|castle|bridge|forest|desert|planet|constellation|star)/.test(s)) {
    return { isJunk: true, reason: "place_or_geography" };
  }
  if (/(book|novel|poem|epic|text|manuscript|myth \(narrative\)|legend \(narrative\)|work of fiction|film|television|opera|song)/.test(s)) {
    return { isJunk: true, reason: "work_or_media" };
  }
  if (/(concept|idea|emotion|virtue|sin|abstract|philosophical|school of thought|disease|event|holiday|festival)/.test(s)) {
    return { isJunk: true, reason: "abstract_concept" };
  }
  return { isJunk: false, reason: null };
}

function classifyKind(p31Qids: string[], instanceLabels: string[]): EntityKind {
  if (hasAnyQid(p31Qids, [QID_DEITY])) return EntityKind.DEITY;

  if (hasAnyQid(p31Qids, [QID_HUMAN, QID_FICTIONAL_CHARACTER])) {
    const joined = instanceLabels.join(" ").toLowerCase();
    if (/(deity|god|goddess)/.test(joined)) return EntityKind.DEITY;
    return EntityKind.HERO;
  }

  const joined = instanceLabels.join(" ").toLowerCase();
  if (/(deity|god|goddess)/.test(joined)) return EntityKind.DEITY;
  if (/(hero|demigod|legendary hero)/.test(joined)) return EntityKind.HERO;
  if (/(spirit|demon|ghost|angel|djinn|jinn|genie)/.test(joined)) return EntityKind.SPIRIT;
  if (/(monster|giant|ogre|titan)/.test(joined)) return EntityKind.MONSTER;
  if (/(mythical creature|legendary creature|dragon|serpent|chimera|griffin|kraken)/.test(joined)) return EntityKind.CREATURE;
  return EntityKind.OTHER;
}

async function resolveLabels(qids: string[]) {
  const map = new Map<string, string>();
  const batches = chunk(qids, 50);

  let done = 0;
  for (const batch of batches) {
    const payload = (await wbGetEntities(batch)) as WbGetEntitiesResponse;
    const entities = payload.entities ?? {};

    for (const qid of batch) {
      const e = entities[qid];
      if (!e || e.missing) continue;
      const label = e.labels?.en?.value;
      if (typeof label === "string" && label.trim()) map.set(qid, label.trim());
    }

    done += batch.length;
    process.stdout.write(`\rResolved type labels ~${done}/${qids.length}`);
  }

  process.stdout.write("\n");
  return map;
}

async function main() {
  const targets = await prisma.mythEntity.findMany({
    // Json fields distinguish DB null vs JSON null; AnyNull covers both.
    where: { claimsJson: { not: Prisma.AnyNull } },
    select: { qid: true, claimsJson: true },
    take: 100000,
  });

  console.log(`Classify targets: ${targets.length}`);

  // First pass: collect P31 QIDs per entity and the global distinct set.
  const p31ByEntity = new Map<string, string[]>();
  const allTypeQids = new Set<string>();

  for (const e of targets) {
    const claims = (e.claimsJson ?? {}) as unknown as ClaimsJson;
    const p31 = extractItemQidsFromClaims(claims, "P31");
    p31ByEntity.set(e.qid, p31);
    for (const q of p31) allTypeQids.add(q);
  }

  const typeQids = [...allTypeQids];
  console.log(`Distinct P31 types: ${typeQids.length}`);

  const typeLabelMap = await resolveLabels(typeQids);

  // Second pass: update entities in batches.
  const BATCH = 500;
  const entityQids = targets.map((t) => t.qid);
  const batches = chunk(entityQids, BATCH);

  let updated = 0;
  for (const batch of batches) {
    await prisma.$transaction(
      batch.map((qid) => {
        const p31Qids = p31ByEntity.get(qid) ?? [];
        const p31Labels = p31Qids
          .map((t) => typeLabelMap.get(t))
          .filter((x): x is string => typeof x === "string");
        const junk = looksLikeJunk(p31Qids, p31Labels);
        const kind = junk.isJunk ? EntityKind.OTHER : classifyKind(p31Qids, p31Labels);

        return prisma.mythEntity.update({
          where: { qid },
          data: {
            instanceOfQids: p31Qids,
            instanceOfLabels: p31Labels,
            kind,
            isJunk: junk.isJunk,
            junkReason: junk.reason,
          },
        });
      })
    );

    updated += batch.length;
    process.stdout.write(`\rUpdated ~${updated}/${entityQids.length}`);
  }

  console.log("\nClassification complete.");
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
