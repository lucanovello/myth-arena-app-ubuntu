import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { EntityKind, Prisma } from "@prisma/client";

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);

  const q = searchParams.get("q")?.trim() ?? "";
  const mythologyQid = searchParams.get("mythology") ?? "";
  const kindParam = searchParams.get("kind") ?? "";
  const kind: EntityKind | null = (Object.values(EntityKind) as string[]).includes(kindParam)
    ? (kindParam as EntityKind)
    : null;

  const includeOther = searchParams.get("includeOther") === "1";
  const includeUnscored = searchParams.get("includeUnscored") === "1";
  const includeJunk = searchParams.get("includeJunk") === "1";

  const page = Math.max(1, parseInt(searchParams.get("page") ?? "1", 10));
  const pageSize = Math.min(50, Math.max(10, parseInt(searchParams.get("pageSize") ?? "20", 10)));
  const skip = (page - 1) * pageSize;

  const where: Prisma.MythEntityWhereInput = {};
  if (!includeJunk) where.isJunk = false;
  if (q) where.label = { contains: q, mode: "insensitive" };
  if (kind) {
    where.kind = kind;
  } else if (!includeOther) {
    where.kind = { not: EntityKind.OTHER };
  }

  if (mythologyQid) {
    where.mythologies = { some: { mythologyQid } };
  }

  if (!includeUnscored) {
    where.stats = { isNot: null };
  }

  const [items, total] = await Promise.all([
    prisma.mythEntity.findMany({
      where,
      skip,
      take: pageSize,
      // Default: show “interesting” entities first (rough power proxy).
      // Prisma doesn't support ordering by a sum of columns without raw SQL;
      // so we order by a few high-signal stats.
      orderBy: [
        { stats: { magic: "desc" } },
        { stats: { strength: "desc" } },
        { stats: { durability: "desc" } },
        { label: "asc" },
      ],
      select: {
        qid: true,
        label: true,
        kind: true,
        isJunk: true,
        junkReason: true,
        imageUrl: true,
        wikiUrlEn: true,
        stats: { select: { strength: true, stamina: true, speed: true, durability: true, magic: true, trickery: true } },
      },
    }),
    prisma.mythEntity.count({ where }),
  ]);

  return NextResponse.json({
    page,
    pageSize,
    total,
    items,
  });
}
