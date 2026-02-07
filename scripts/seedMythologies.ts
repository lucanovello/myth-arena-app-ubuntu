import { prisma } from "./prisma";
import { wdqs } from "./wdqs";

type WdqsBindingValue = { value: string };
type WdqsResponse = {
  results?: {
    bindings?: Array<Record<string, WdqsBindingValue | undefined>>;
  };
};

const QUERY = `
SELECT ?mythology ?mythologyLabel ?mythologyDescription ?sitelinks WHERE {
  ?mythology wdt:P31/wdt:P279* wd:Q9134 .
  ?mythology wikibase:sitelinks ?sitelinks .
  SERVICE wikibase:label { bd:serviceParam wikibase:language "en". }
}
ORDER BY DESC(?sitelinks)
LIMIT 80
`;

async function main() {
  const data = await wdqs(QUERY);
  const bindings = (data as WdqsResponse).results?.bindings ?? [];
  const rows = bindings.map((b) => {
    const mythologyUri = b.mythology?.value ?? "";
    const qid = mythologyUri.split("/").pop() || mythologyUri;
    return {
      qid,
      label: b.mythologyLabel?.value ?? qid,
      description: b.mythologyDescription?.value ?? null,
      sitelinks: parseInt(b.sitelinks?.value ?? "0", 10),
    };
  });

  for (const r of rows) {
    await prisma.mythology.upsert({
      where: { qid: r.qid },
      update: { label: r.label, description: r.description, sitelinks: r.sitelinks },
      create: { qid: r.qid, label: r.label, description: r.description, sitelinks: r.sitelinks },
    });
  }

  console.log(`Seeded/updated ${rows.length} mythologies.`);
}

main().catch((e) => { console.error(e); process.exit(1); })
  .finally(() => prisma.$disconnect());
