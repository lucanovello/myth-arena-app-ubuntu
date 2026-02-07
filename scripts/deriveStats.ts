import { prisma } from "./prisma";

type StatKey = "strength" | "stamina" | "speed" | "durability" | "magic" | "trickery";
type StatVec = Record<StatKey, number>;

type StatHit = {
  label: string;
  source: string;
  evidence: string | null;
  bump: Partial<StatVec>;
};

type RationaleBase = {
  kind: string;
  degree: number;
  influence: number;
  hits: StatHit[];
};

const STAT_KEYS: StatKey[] = ["strength", "stamina", "speed", "durability", "magic", "trickery"];

function baseByKind(kind: string): StatVec {
  // modest baselines; normalization later will stretch to 0–100
  switch (kind) {
    case "DEITY":   return { strength: 20, stamina: 18, speed: 16, durability: 20, magic: 30, trickery: 14 };
    case "HERO":    return { strength: 22, stamina: 22, speed: 18, durability: 16, magic: 10, trickery: 12 };
    case "MONSTER": return { strength: 26, stamina: 18, speed: 12, durability: 24, magic: 14, trickery: 10 };
    case "SPIRIT":  return { strength: 10, stamina: 14, speed: 18, durability: 12, magic: 26, trickery: 22 };
    case "CREATURE":return { strength: 16, stamina: 16, speed: 16, durability: 16, magic: 14, trickery: 14 };
    default:        return { strength: 14, stamina: 14, speed: 14, durability: 14, magic: 14, trickery: 14 };
  }
}

function add(vec: StatVec, bump: Partial<StatVec>) {
  for (const k of STAT_KEYS) {
    if (typeof bump[k] === "number") vec[k] += bump[k]!;
  }
}

function clamp01(n: number) { return Math.max(0, Math.min(1, n)); }

function normalize(all: Array<{ qid: string; raw: StatVec }>) {
  const min: StatVec = { strength: Infinity, stamina: Infinity, speed: Infinity, durability: Infinity, magic: Infinity, trickery: Infinity };
  const max: StatVec = { strength: -Infinity, stamina: -Infinity, speed: -Infinity, durability: -Infinity, magic: -Infinity, trickery: -Infinity };

  for (const e of all) {
    for (const k of STAT_KEYS) {
      min[k] = Math.min(min[k], e.raw[k]);
      max[k] = Math.max(max[k], e.raw[k]);
    }
  }

  return { min, max };
}

function floorFor(kind: string, isJunk: boolean) {
  if (isJunk) return 0;
  // OTHER can still be “real but uncertain”; keep it non-zero.
  return 10;
}

function scaleToFloorCeil(t01: number, floor: number, ceil = 100) {
  const t = clamp01(t01);
  return Math.round(floor + t * (ceil - floor));
}

function scoreFromLabel(label: string): Partial<StatVec> {
  const s = label.toLowerCase();

  // Combat-ish
  if (/(war|battle|weapon|spear|sword|blade|champion)/.test(s)) return { strength: 6, stamina: 3 };
  // Storm/fire/lightning
  if (/(storm|thunder|lightning|fire|flame|sun)/.test(s)) return { magic: 7, strength: 2 };
  // Underworld/death
  if (/(death|underworld|hell|grave|ghost)/.test(s)) return { magic: 5, trickery: 3, durability: 2 };
  // Sea/river/ocean
  if (/(sea|ocean|river|water|storm sea)/.test(s)) return { magic: 5, durability: 2 };
  // Trick/shape
  if (/(trick|deceit|illusion|mask|shapeshift|change form|transform)/.test(s)) return { trickery: 7, magic: 2 };
  // Speed/flying
  if (/(flight|flying|wing|wind|swift|speed)/.test(s)) return { speed: 7 };
  // Strength animals
  if (/(bull|boar|bear|lion|giant)/.test(s)) return { strength: 5, durability: 2 };
  // Serpents/dragons
  if (/(dragon|serpent|snake)/.test(s)) return { magic: 4, durability: 3, trickery: 2 };

  return {};
}

function weightBySource(sourceOrEvidence: string | null | undefined): number {
  // You stored AbilityTag.source like "Wikidata:P2925" and EntityAbility.evidence like "wikidata:P2925"
  const s = (sourceOrEvidence ?? "").toUpperCase();
  if (s.includes("P2925")) return 1.35; // domain-of-deity is strong “power signal” :contentReference[oaicite:3]{index=3}
  if (s.includes("P4185")) return 1.15; // iconographic symbol :contentReference[oaicite:4]{index=4}
  if (s.includes("P4675")) return 1.25; // appears in the form of :contentReference[oaicite:5]{index=5}
  if (s.includes("P8822")) return 1.10; // epithet (flavor) :contentReference[oaicite:6]{index=6}
  if (s.includes("P3091")) return 1.05; // mount (light signal) :contentReference[oaicite:7]{index=7}
  if (s.includes("P2563")) return 1.50; // direct “ability” signal
  if (s.includes("P1552")) return 1.00; // very broad
  return 1.0;
}

function combinedWeight(tagSource: string, evidence: string | null): number {
  // Avoid double-amplifying the same property through (tagSource * evidence).
  return Math.max(weightBySource(tagSource), weightBySource(evidence));
}

async function main() {
  // Pull entities + relationship degree + ability labels/sources
  const entities = await prisma.mythEntity.findMany({
    select: { qid: true, kind: true, isJunk: true },
  });

  // Degree map
  const outDeg = await prisma.relationshipEdge.groupBy({
    by: ["fromQid"],
    _count: { _all: true },
  });
  const inDeg = await prisma.relationshipEdge.groupBy({
    by: ["toQid"],
    _count: { _all: true },
  });

  const degree = new Map<string, number>();
  for (const r of outDeg) degree.set(r.fromQid, (degree.get(r.fromQid) ?? 0) + r._count._all);
  for (const r of inDeg) degree.set(r.toQid, (degree.get(r.toQid) ?? 0) + r._count._all);

  const abilityLinks = await prisma.entityAbility.findMany({
    include: { ability: true },
  });

  const abilitiesByEntity = new Map<string, Array<{ label: string; tagSource: string; evidence: string | null }>>();
  for (const link of abilityLinks) {
    const arr = abilitiesByEntity.get(link.entityQid) ?? [];
    arr.push({ label: link.ability.label, tagSource: link.ability.source, evidence: link.evidence ?? null });
    abilitiesByEntity.set(link.entityQid, arr);
  }

  // First pass: raw scoring
  const scored: Array<{ qid: string; kind: string; isJunk: boolean; raw: StatVec; rationale: RationaleBase }> = [];

  for (const e of entities) {
    const raw = baseByKind(e.kind);
    const hits: StatHit[] = [];

    // Ability/tag bumps
    const tags = abilitiesByEntity.get(e.qid) ?? [];
    for (const t of tags) {
      const bump = scoreFromLabel(t.label);
      const w = combinedWeight(t.tagSource, t.evidence);
      const scaled: Partial<StatVec> = {};
      for (const k of STAT_KEYS) {
        const v = bump[k];
        if (typeof v === "number") scaled[k] = v * w;
      }
      add(raw, scaled);
      if (Object.keys(scaled).length) hits.push({ label: t.label, source: t.tagSource, evidence: t.evidence, bump: scaled });
    }

    // Relationship degree (influence proxy)
    const deg = degree.get(e.qid) ?? 0;
    const influence = Math.log1p(deg); // 0..~8-ish
    add(raw, { durability: influence * 0.8, magic: influence * 0.6, trickery: influence * 0.3 });

    scored.push({
      qid: e.qid,
      kind: e.kind,
      isJunk: e.isJunk,
      raw,
      rationale: {
        kind: e.kind,
        degree: deg,
        influence,
        hits: hits.slice(0, 50),
      },
    });
  }

  // Normalize within-kind (avoids global normalization collapsing many entities to ~0)
  const byKind = new Map<string, Array<{ qid: string; kind: string; raw: StatVec; rationale: RationaleBase }>>();
  for (const e of scored) {
    const arr = byKind.get(e.rationale.kind) ?? [];
    arr.push({ qid: e.qid, kind: e.rationale.kind, raw: e.raw, rationale: e.rationale });
    byKind.set(e.rationale.kind, arr);
  }

  const minMaxByKind = new Map<string, { min: StatVec; max: StatVec }>();
  for (const [kind, arr] of byKind) {
    minMaxByKind.set(kind, normalize(arr));
  }

  let upserts = 0;
  for (const e of scored) {
    const norm = {} as Record<StatKey, number>;

    const kind = e.rationale.kind as string;
    const { min, max } = minMaxByKind.get(kind) ?? normalize([e]);
    const floor = floorFor(kind, e.isJunk);

    for (const k of STAT_KEYS) {
      const denom = max[k] - min[k];
      const t = denom <= 0 ? 0 : (e.raw[k] - min[k]) / denom;
      norm[k] = scaleToFloorCeil(t, floor, 100);
    }

    await prisma.derivedStats.upsert({
      where: { entityQid: e.qid },
      update: { ...norm, rationale: { ...e.rationale, raw: e.raw, kindFloor: floor, min, max } },
      create: { entityQid: e.qid, ...norm, rationale: { ...e.rationale, raw: e.raw, kindFloor: floor, min, max } },
    });

    upserts++;
    if (upserts % 250 === 0) process.stdout.write(`\rUpserted ${upserts}/${scored.length}`);
  }

  console.log(`\nDerivedStats complete: ${upserts}`);
}

main()
  .catch((e) => { console.error(e); process.exit(1); })
  .finally(async () => { await prisma.$disconnect(); });
