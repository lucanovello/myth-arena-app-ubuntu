import { prisma } from "./prisma";

/**
 * Curated set of major mythologies.
 * This avoids WDQS taxonomy weirdness and keeps the dataset tight + explainable.
 *
 * You can add/remove QIDs any time and re-run this script.
 */
const MAJOR_MYTHOLOGIES: { qid: string; label: string }[] = [
  { qid: "Q34726", label: "Greek mythology" },
  { qid: "Q128285", label: "Norse mythology" },
  { qid: "Q205740", label: "Egyptian mythology" },
  { qid: "Q122173", label: "Roman mythology" },
  { qid: "Q814158", label: "Japanese mythology" },
  { qid: "Q210677", label: "Chinese mythology" },
  { qid: "Q220734", label: "Maya mythology" },
  { qid: "Q391184", label: "Aztec mythology" },
  { qid: "Q1130378", label: "Persian mythology" },

  // “broad but useful” groupings
  { qid: "Q3859459", label: "Mesopotamian mythology" },

  // already-good ones from your run
  { qid: "Q878062", label: "Hindu mythology" },
  { qid: "Q1106575", label: "Celtic mythology" },
  { qid: "Q201571", label: "Slavic mythology" },
  { qid: "Q1009917", label: "Germanic mythology" },
  { qid: "Q805779", label: "Baltic mythology" },
  { qid: "Q588796", label: "Turkic mythology" },

  // optional / debatable “mythology vs religion” bucket (fine to keep)
  { qid: "Q275051", label: "Sumerian religion" },

  { qid: "Q1084084", label: "Christian mythology" },
];


async function main() {
  // First mark everything non-major
  await prisma.mythology.updateMany({ data: { isMajor: false } });

  for (const m of MAJOR_MYTHOLOGIES) {
    await prisma.mythology.upsert({
      where: { qid: m.qid },
      update: { label: m.label, isMajor: true },
      create: { qid: m.qid, label: m.label, isMajor: true },
    });
  }

  console.log(`Set isMajor=true for curated list: ${MAJOR_MYTHOLOGIES.length}`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
