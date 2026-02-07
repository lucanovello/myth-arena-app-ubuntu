import { EntityKind, Prisma } from "@prisma/client";
import { prisma } from "./prisma";

function pct(n: number, d: number) {
  if (!d) return "0.00";
  return ((n / d) * 100).toFixed(2);
}

async function main() {
  const [mythologies, entities, entityMyths, edges, tags, links, stats] = await Promise.all([
    prisma.mythology.count(),
    prisma.mythEntity.count(),
    prisma.entityMythology.count(),
    prisma.relationshipEdge.count(),
    prisma.abilityTag.count(),
    prisma.entityAbility.count(),
    prisma.derivedStats.count(),
  ]);

  console.log("== Counts ==");
  console.log({ mythologies, entities, entityMyths, edges, tags, links, stats });

  const [fetched, withClaims, withImage, withWiki] = await Promise.all([
    prisma.mythEntity.count({ where: { lastFetchedAt: { not: null } } }),
    prisma.mythEntity.count({ where: { claimsJson: { not: Prisma.AnyNull } } }),
    prisma.mythEntity.count({ where: { imageUrl: { not: null } } }),
    prisma.mythEntity.count({ where: { wikiUrlEn: { not: null } } }),
  ]);

  console.log("\n== Coverage (MythEntity) ==");
  console.log({
    fetched: `${fetched}/${entities} (${pct(fetched, entities)}%)`,
    withClaims: `${withClaims}/${entities} (${pct(withClaims, entities)}%)`,
    withImage: `${withImage}/${entities} (${pct(withImage, entities)}%)`,
    withWiki: `${withWiki}/${entities} (${pct(withWiki, entities)}%)`,
  });

  const [junkCount, notJunkCount] = await Promise.all([
    prisma.mythEntity.count({ where: { isJunk: true } }),
    prisma.mythEntity.count({ where: { isJunk: false } }),
  ]);

  const junkByReason = await prisma.mythEntity.groupBy({
    by: ["junkReason"],
    where: { isJunk: true },
    _count: { _all: true },
  });

  const otherNotJunk = await prisma.mythEntity.count({
    where: { kind: EntityKind.OTHER, isJunk: false },
  });

  console.log("\n== Junk ==");
  console.log({ junk: junkCount, notJunk: notJunkCount, otherNotJunk });
  console.log(
    "junkByReason:",
    junkByReason
      .slice()
      .sort((a, b) => (b._count?._all ?? 0) - (a._count?._all ?? 0))
      .map((r) => ({ junkReason: r.junkReason ?? "(null)", count: r._count?._all ?? 0 }))
  );

  const pendingLabels = await prisma.abilityTag.count({
    where: { label: "(pending label)" },
  });

  const tagBySource = await prisma.abilityTag.groupBy({
    by: ["source"],
    _count: { _all: true },
  });

  const evidenceDist = await prisma.entityAbility.groupBy({
    by: ["evidence"],
    _count: { _all: true },
  });

  const topTags = await prisma.entityAbility.groupBy({
    by: ["abilityId"],
    _count: { _all: true },
  });

  const top10 = topTags
    .slice()
    .sort((a, b) => (b._count?._all ?? 0) - (a._count?._all ?? 0))
    .slice(0, 10);

  const topTagLabels = await prisma.abilityTag.findMany({
    where: { id: { in: top10.map((t) => t.abilityId) } },
    select: { id: true, label: true, source: true },
  });
  const topMap = new Map(topTagLabels.map((t) => [t.id, t] as const));

  console.log("\n== Abilities ==");
  console.log({ pendingLabels });
  console.log(
    "tagBySource:",
    tagBySource
      .slice()
      .sort((a, b) => (b._count?._all ?? 0) - (a._count?._all ?? 0))
      .map((r) => ({ source: r.source, count: r._count?._all ?? 0 }))
  );
  console.log(
    "evidenceDist:",
    evidenceDist
      .slice()
      .sort((a, b) => (b._count?._all ?? 0) - (a._count?._all ?? 0))
      .slice(0, 10)
      .map((r) => ({ evidence: r.evidence ?? "(null)", count: r._count?._all ?? 0 }))
  );

  console.log(
    "topTags:",
    top10.map((t) => {
      const meta = topMap.get(t.abilityId);
      return { id: t.abilityId, label: meta?.label ?? t.abilityId, source: meta?.source ?? "?", entities: t._count?._all ?? 0 };
    })
  );

  console.log("\n== DerivedStats spread (excluding junk; entities with stats only) ==");
  const spread = await prisma.mythEntity.groupBy({
    by: ["kind"],
    where: { isJunk: false, stats: { isNot: null } },
    _count: { _all: true },
    orderBy: { kind: "asc" },
  });
  console.log(spread.map((r) => ({ kind: r.kind, n: r._count._all })));

  console.log("\n== Anomalies ==");
  const [entitiesWithoutMyth, mythWithoutEntities, abilityWithoutEntities] = await Promise.all([
    prisma.mythEntity.count({ where: { mythologies: { none: {} } } }),
    prisma.mythology.count({ where: { entities: { none: {} } } }),
    prisma.abilityTag.count({ where: { entities: { none: {} } } }),
  ]);
  console.log({ entitiesWithoutMyth, mythWithoutEntities, abilityWithoutEntities });
}

main()
  .catch((e: unknown) => {
    const code = typeof e === "object" && e && "code" in e ? (e as { code?: unknown }).code : undefined;
    if (code === "P1001") {
      console.error("Database not reachable. Is Postgres running on localhost:5433 and does DATABASE_URL point to it?");
      process.exit(1);
    }

    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
