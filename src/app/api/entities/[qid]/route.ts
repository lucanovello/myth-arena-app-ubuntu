import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

export async function GET(
  _req: NextRequest,
  ctx: { params: Promise<{ qid: string }> }
) {
  const { qid } = await ctx.params;

  const entity = await prisma.mythEntity.findUnique({
    where: { qid },
    select: {
      qid: true,
      label: true,
      description: true,
      kind: true,
      isJunk: true,
      junkReason: true,
      wikiTitleEn: true,
      wikiUrlEn: true,
      imageCommons: true,
      imageUrl: true,
      lastFetchedAt: true,
      instanceOfQids: true,
      instanceOfLabels: true,
      stats: { select: { strength: true, stamina: true, speed: true, durability: true, magic: true, trickery: true, rationale: true } },
      mythologies: {
        select: {
          source: true,
          mythology: { select: { qid: true, label: true, isMajor: true, sitelinks: true } },
        },
      },
      abilities: {
        select: {
          confidence: true,
          evidence: true,
          ability: { select: { id: true, label: true, source: true, description: true } },
        },
      },
      outgoing: {
        select: {
          id: true,
          type: true,
          propertyPid: true,
          evidence: true,
          to: {
            select: {
              qid: true,
              label: true,
              kind: true,
              isJunk: true,
              imageUrl: true,
              stats: { select: { strength: true, stamina: true, speed: true, durability: true, magic: true, trickery: true } },
            },
          },
        },
      },
      incoming: {
        select: {
          id: true,
          type: true,
          propertyPid: true,
          evidence: true,
          from: {
            select: {
              qid: true,
              label: true,
              kind: true,
              isJunk: true,
              imageUrl: true,
              stats: { select: { strength: true, stamina: true, speed: true, durability: true, magic: true, trickery: true } },
            },
          },
        },
      },
    },
  });

  if (!entity) return NextResponse.json({ error: "Not found" }, { status: 404 });
  return NextResponse.json(entity);
}
