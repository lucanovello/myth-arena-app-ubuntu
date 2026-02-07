import { prisma } from "./prisma";
import { wdqs } from "./wdqs";
import { CONFIG } from "./config";
import { EntityKind } from "@prisma/client";

type WdqsBindingValue = { value: string };
type WdqsResponse = {
  results?: {
    bindings?: Array<Record<string, WdqsBindingValue | undefined>>;
  };
};


function rosterQuery(mythQid: string, afterQid?: string) {
  const cursorFilter = afterQid ? `FILTER(STR(?entity) > STR(wd:${afterQid}))` : "";

  return `
SELECT ?entity ?entityLabel ?entityDescription
       (GROUP_CONCAT(DISTINCT ?p31; separator="|") AS ?p31s)
       (GROUP_CONCAT(DISTINCT ?p31Label; separator="|") AS ?p31Labels)
       (SAMPLE(?enwikiTitle) AS ?enwikiTitle)
WHERE {
  VALUES ?MYTH { wd:${mythQid} }
  ?entity (wdt:P1080|wdt:P361|wdt:P1049) ?MYTH .
  FILTER EXISTS { ?entity wdt:P31/wdt:P279* wd:Q24334685 . }  # mythical entity

  ${cursorFilter}

  OPTIONAL {
    ?entity wdt:P31 ?p31 .
    OPTIONAL { ?p31 rdfs:label ?p31Label FILTER (lang(?p31Label) = "en") }
  }
  OPTIONAL {
    ?entity schema:about ?enwiki ;
            schema:isPartOf <https://en.wikipedia.org/> ;
            schema:name ?enwikiTitle .
  }

  SERVICE wikibase:label { bd:serviceParam wikibase:language "en". }
}
GROUP BY ?entity ?entityLabel ?entityDescription
ORDER BY ?entity
LIMIT ${CONFIG.wdqsPageSize}
`;
}

function qidFromUri(uri: string) {
  return uri.split("/").pop()!;
}
function splitPipe(s?: string): string[] {
  if (!s) return [];
  return s.split("|").map(x => x.trim()).filter(Boolean);
}

// Prefer stable QID signals when available, and only fall back to labels.
// (These are broad, widely-used Wikidata classes; expand carefully.)
const QID_HUMAN = "Q5";
const QID_DEITY = "Q22989102";
const QID_FICTIONAL_CHARACTER = "Q95074";

function hasAnyQid(p31Qids: string[], qids: string[]) {
  const set = new Set(p31Qids);
  return qids.some((q) => set.has(q));
}

type JunkCheck = { isJunk: boolean; reason: string | null };

function looksLikeJunk(p31Qids: string[], instanceLabels: string[]): JunkCheck {
  // If Wikidata says it's explicitly character-like, do not junk it.
  if (hasAnyQid(p31Qids, [QID_DEITY, QID_HUMAN, QID_FICTIONAL_CHARACTER])) {
    return { isJunk: false, reason: null };
  }

  const s = instanceLabels.join(" ").toLowerCase();
  // Places / geography
  if (/(mountain|river|lake|sea|ocean|island|continent|country|city|town|village|region|valley|cave|temple|palace|castle|bridge|forest|desert|planet|constellation|star)/.test(s)) {
    return { isJunk: true, reason: "place_or_geography" };
  }
  // Works / texts / media
  if (/(book|novel|poem|epic|text|manuscript|myth \(narrative\)|legend \(narrative\)|work of fiction|film|television|opera|song)/.test(s)) {
    return { isJunk: true, reason: "work_or_media" };
  }
  // Abstract concepts
  if (/(concept|idea|emotion|virtue|sin|abstract|philosophical|school of thought|disease|event|holiday|festival)/.test(s)) {
    return { isJunk: true, reason: "abstract_concept" };
  }
  return { isJunk: false, reason: null };
}

function classifyKind(p31Qids: string[], instanceLabels: string[]): EntityKind {
  if (hasAnyQid(p31Qids, [QID_DEITY])) return EntityKind.DEITY;

  // Human/fictional character are usually “character-like” even if the specific role isn't labeled well.
  if (hasAnyQid(p31Qids, [QID_HUMAN, QID_FICTIONAL_CHARACTER])) {
    // If it explicitly looks like a deity, keep deity.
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

async function main() {
  const mythologies = await prisma.mythology.findMany({
    where: { isMajor: true },
    orderBy: [{ sitelinks: "desc" }],
  });

  for (const myth of mythologies) {
    if (myth.rosterDoneAt) {
      console.log(`Skipping ${myth.label} (already done)`);
      continue;
    }

    console.log(`\n== Roster: ${myth.label} (${myth.qid}) ==`);
    let last = myth.rosterCursorQid ?? undefined;

    for (;;) {
      const data = await wdqs(rosterQuery(myth.qid, last));
      const rows = (data as WdqsResponse).results?.bindings ?? [];
      if (!rows.length) break;

      const qids = rows
        .map((r) => qidFromUri(r.entity?.value ?? ""))
        .filter((q) => q);

      for (const r of rows) {
        const entityUri = r.entity?.value ?? "";
        if (!entityUri) continue;

        const qid = qidFromUri(entityUri);
        const label = r.entityLabel?.value ?? qid;
        const description = r.entityDescription?.value ?? null;

        const p31Qids = splitPipe(r.p31s?.value).map(uri => qidFromUri(uri));
        const p31Labels = splitPipe(r.p31Labels?.value);
        const kind = classifyKind(p31Qids, p31Labels);
        const junk = looksLikeJunk(p31Qids, p31Labels);
        const isJunk = junk.isJunk;

        const enwikiTitle = r.enwikiTitle?.value ?? null;
        const wikiUrlEn = enwikiTitle
          ? `https://en.wikipedia.org/wiki/${encodeURIComponent(enwikiTitle.replace(/ /g, "_"))}`
          : null;

        await prisma.mythEntity.upsert({
          where: { qid },
          update: {
            label,
            description,
            kind: isJunk ? EntityKind.OTHER : kind,
            isJunk,
            junkReason: junk.reason,
            instanceOfQids: p31Qids,
            instanceOfLabels: p31Labels,
            wikiTitleEn: enwikiTitle,
            wikiUrlEn,
          },
          create: {
            qid,
            label,
            description,
            kind: isJunk ? EntityKind.OTHER : kind,
            isJunk,
            junkReason: junk.reason,
            instanceOfQids: p31Qids,
            instanceOfLabels: p31Labels,
            wikiTitleEn: enwikiTitle,
            wikiUrlEn,
          },
        });

        // Keep the roster “tight”: don't link obvious non-character items into mythologies.
        // (We still upsert the entity record so later scripts can enrich/classify if needed.)
        if (!isJunk) {
          await prisma.entityMythology.upsert({
            where: { entityQid_mythologyQid: { entityQid: qid, mythologyQid: myth.qid } },
            update: { source: "P1080|P361|P1049" },
            create: { entityQid: qid, mythologyQid: myth.qid, source: "P1080|P361|P1049" },
          });
        }
      }

      last = qids[qids.length - 1];

      await prisma.mythology.update({
        where: { qid: myth.qid },
        data: { rosterCursorQid: last },
      });

      console.log(`+${rows.length} (cursor=${last})`);
    }

    await prisma.mythology.update({
      where: { qid: myth.qid },
      data: { rosterDoneAt: new Date() },
    });

    console.log(`Done: ${myth.label}`);
  }
}

main().catch((e) => { console.error(e); process.exit(1); })
  .finally(() => prisma.$disconnect());
