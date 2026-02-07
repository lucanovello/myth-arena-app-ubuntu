import { prisma } from "./prisma";
import { chunk } from "./http";
import { wbGetEntities } from "./wikidataApi";

type WikidataEntity = {
  missing?: boolean;
  labels?: { en?: { value?: string } };
  descriptions?: { en?: { value?: string } };
};

type WbGetEntitiesResponse = {
  entities?: Record<string, WikidataEntity>;
};

async function main() {
  // Only resolve ones still placeholder-ish
  const tags = await prisma.abilityTag.findMany({
    where: {
      OR: [{ label: "(pending label)" }, { label: { startsWith: "Q" } }],
    },
    select: { id: true },
    take: 20000,
  });

  const ids = tags.map((t) => t.id);
  console.log(`Ability tags to resolve: ${ids.length}`);

  const batches = chunk(ids, 50);

  let done = 0;
  for (const batch of batches) {
    const payload = (await wbGetEntities(batch)) as WbGetEntitiesResponse;
    const entities = payload.entities ?? {};

    for (const id of batch) {
      const e = entities[id];
      if (!e || e.missing) continue;

      const label = e.labels?.en?.value ?? id;
      const description = e.descriptions?.en?.value ?? null;

      await prisma.abilityTag.update({
        where: { id },
        data: { label, description },
      });
    }

    done += batch.length;
    process.stdout.write(`\rResolved ~${done}/${ids.length}`);
  }

  console.log("\nAbility label resolution complete.");
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
