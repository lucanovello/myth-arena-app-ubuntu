import { Prisma } from "@prisma/client";
import { prisma } from "./prisma";
import { chunk } from "./http";

/**
 * Structured “power signal” properties (items/QIDs) commonly used for myth figures.
 * We only extract values that are Wikidata Items (QIDs) so your label-resolver
 * (wbgetentities) keeps working.
 */
const SIGNAL_PIDS = [
  "P2563", // superhuman feature or ability
  "P1552", // has characteristic
  "P2925", // domain of saint or deity
  "P4185", // iconographic symbol
  "P4675", // appears in the form of
  "P8822", // epithet
  "P3091", // mount
 ] as const;

type WikidataStatement = {
  mainsnak?: {
    datavalue?: {
      value?: unknown;
    };
  };
};

type ClaimsJson = Record<string, unknown>;

function parseEvidence(evidence: string | null | undefined): string[] {
  if (!evidence) return [];
  return evidence
    .split("|")
    .map((s) => s.trim())
    .filter(Boolean);
}

function stableJoinEvidence(values: Iterable<string>): string {
  // keep deterministic ordering for idempotency
  return [...new Set([...values])].sort().join("|");
}

function extractItemQids(claims: ClaimsJson, pid: string): string[] {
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

  // uniq
  return [...new Set(out)];
}

async function main() {
  // IMPORTANT: For Json fields Prisma distinguishes DB null vs JSON null.
  // Use Prisma.AnyNull to exclude both kinds of null. :contentReference[oaicite:1]{index=1}
  const entities = await prisma.mythEntity.findMany({
    where: { claimsJson: { not: Prisma.AnyNull } },
    select: { qid: true, claimsJson: true },
  });

  console.log(`Signal extraction targets: ${entities.length}`);

  const BATCH = 200;
  const batches = chunk(entities, BATCH);

  let totalLinks = 0;
  let totalTags = 0;

  for (const batch of batches) {
    const tagCreates: { id: string; label: string; source: string; description?: string | null }[] =
      [];
    const linkCreates: {
      entityQid: string;
      abilityId: string;
      confidence: number;
      evidence?: string | null;
    }[] = [];

    // Track evidence per (entity, ability) so we can merge it even when the row already exists.
    const evidenceByLink = new Map<string, Set<string>>();

    const seenTags = new Set<string>();
    const seenLinks = new Set<string>(); // entityQid|abilityId

    for (const e of batch) {
      const claims = e.claimsJson as unknown as ClaimsJson;

      for (const pid of SIGNAL_PIDS) {
        const qids = extractItemQids(claims, pid);

        for (const abilityId of qids) {
          // AbilityTag.id is the QID string in your schema
          if (!seenTags.has(abilityId)) {
            seenTags.add(abilityId);
            tagCreates.push({
              id: abilityId,
              label: "(pending label)",
              source: `Wikidata:${pid}`,
              description: null,
            });
          }

          const k = `${e.qid}|${abilityId}`;
          if (!seenLinks.has(k)) {
            seenLinks.add(k);
            linkCreates.push({
              entityQid: e.qid,
              abilityId,
              confidence: 1.0,
              evidence: `wikidata:${pid}`,
            });
          }

          const set = evidenceByLink.get(k) ?? new Set<string>();
          set.add(`wikidata:${pid}`);
          evidenceByLink.set(k, set);
        }
      }
    }

    if (tagCreates.length) {
      const res = await prisma.abilityTag.createMany({
        data: tagCreates,
        skipDuplicates: true,
      });
      totalTags += res.count;
    }

    if (linkCreates.length) {
      // Merge evidence for links that already exist.
      // Note: We use a broad query (entityQid IN batch) and then merge only the keys we care about.
      const entityQids = [...new Set(linkCreates.map((l) => l.entityQid))];
      const existing = await prisma.entityAbility.findMany({
        where: {
          entityQid: { in: entityQids },
        },
        select: { entityQid: true, abilityId: true, evidence: true },
      });

      const existingEvidence = new Map<string, Set<string>>();
      for (const row of existing) {
        const key = `${row.entityQid}|${row.abilityId}`;
        if (!evidenceByLink.has(key)) continue;
        existingEvidence.set(key, new Set(parseEvidence(row.evidence)));
      }

      // Create missing links first (fast path)
      const res = await prisma.entityAbility.createMany({
        data: linkCreates.map((l) => ({
          ...l,
          evidence: stableJoinEvidence(evidenceByLink.get(`${l.entityQid}|${l.abilityId}`) ?? []),
        })),
        skipDuplicates: true, // relies on your @@id([entityQid, abilityId])
      });
      totalLinks += res.count;

      // Update existing links only if merging adds new evidence.
      const updates = [] as ReturnType<typeof prisma.entityAbility.update>[];
      for (const [key, newSet] of evidenceByLink) {
        const prev = existingEvidence.get(key);
        if (!prev) continue;
        const merged = new Set<string>([...prev, ...newSet]);
        const mergedStr = stableJoinEvidence(merged);
        const prevStr = stableJoinEvidence(prev);
        if (mergedStr === prevStr) continue;
        const [entityQid, abilityId] = key.split("|");
        updates.push(
          prisma.entityAbility.update({
            where: { entityQid_abilityId: { entityQid, abilityId } },
            data: { evidence: mergedStr },
          })
        );
      }

      if (updates.length) {
        // Chunk to keep transactions reasonable
        const updateBatches = chunk(updates, 250);
        for (const u of updateBatches) {
          await prisma.$transaction(u);
        }
      }
    }

    process.stdout.write(
      `\rProcessed ${Math.min((batches.indexOf(batch) + 1) * BATCH, entities.length)}/${entities.length} | +tags ${totalTags} | +links ${totalLinks}`
    );
  }

  console.log("\nSignal extraction complete.");
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
