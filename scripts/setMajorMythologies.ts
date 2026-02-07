import { prisma } from "./prisma";
import { CONFIG } from "./config";


async function main() {
  const all = await prisma.mythology.findMany({ orderBy: [{ sitelinks: "desc" }] });

  const top = all.slice(0, CONFIG.topMythologies).map((m) => m.qid);
  const rest = all.slice(CONFIG.topMythologies).map((m) => m.qid);

  if (top.length) {
    await prisma.mythology.updateMany({ where: { qid: { in: top } }, data: { isMajor: true } });
  }
  if (rest.length) {
    await prisma.mythology.updateMany({ where: { qid: { in: rest } }, data: { isMajor: false } });
  }

  console.log(`Set isMajor=true for top ${CONFIG.topMythologies}.`);
}

main().catch((e) => { console.error(e); process.exit(1); })
  .finally(() => prisma.$disconnect());
