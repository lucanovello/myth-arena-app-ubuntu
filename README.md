# Myth Arena

Myth Arena is a Next.js + Prisma app that ingests mythological entities from Wikidata and exposes them as a browsable “arena roster” (with tags, relationships, and derived stats).

## Stack

- Next.js (App Router)
- Postgres
- Prisma (migrations + Prisma Client)
- Wikidata:
	- WDQS (SPARQL) for discovery / roster building
	- `wbgetentities` API for hydration (labels, descriptions, claims, sitelinks)

## Project layout

- `prisma/schema.prisma`: database schema
- `scripts/`: ingestion + enrichment + stats pipeline
- `src/app/api/entities`: JSON API for list/detail entity views

## Setup

1) Install deps

```bash
npm install
```

2) Configure env

Create `.env` with a `DATABASE_URL`.

Example (Docker Postgres on `localhost:5433`):

```bash
DATABASE_URL="postgresql://USER:PASSWORD@localhost:5433/myth_arena?schema=public"
```

3) Run migrations

```bash
npx prisma migrate dev
```

## Dev server

```bash
npm run dev
```

API routes:

- `GET /api/entities`
- `GET /api/entities/:qid`

## Data pipeline (Wikidata → Postgres)

All scripts are designed to be rerunnable/idempotent (they use upserts + uniqueness constraints).

Important: set a real User-Agent for Wikidata requests.

```bash
export USER_AGENT='myth-arena/0.1 (you@example.com)'
```

Recommended run order:

```bash
# 1) Discover mythologies
npm run myth:seed

# 2) Mark major mythologies (top sitelinks)
npm run myth:major

# (optional) curated majors
# npm run myth:major:curated

# 3) Fetch roster entities for major mythologies
npm run myth:roster

# 4) Hydrate entities (claims/sitelinks/images) + relationship edges
npm run myth:enrich

# 5) Resolve ability tag labels (turn QIDs into readable labels)
npm run myth:abilities:labels

# 6) Extract “ability signals” from stored claims
npm run myth:signals

# 7) Classify entities from full P31 types (also sets junk flags)
npm run myth:classify

# 8) Derive stats for browsing and battles
npm run myth:stats

# (optional) Print a quick DB health snapshot
npm run myth:verify
```

## Organization rules (junk + classification)

We ingest broadly but keep browsing clean:

- Entities can be marked `isJunk=true` with a `junkReason` (e.g. places, texts, abstract concepts).
- List API excludes junk by default; add `includeJunk=1` to include it.
- Classification prefers QID/type signals over label substring checks, with a “character override”:
	- If Wikidata types indicate deity/human/fictional character, we do not mark junk.

## Quick verification checklist

DB sanity (psql note: `psql` does not accept Prisma's `?schema=public` param, so strip it):

```bash
set -a; source .env; set +a
PSQL_URL="$(echo "$DATABASE_URL" | sed 's/?schema=public//')"

psql "$PSQL_URL" -c 'SELECT COUNT(*) AS entities, SUM(CASE WHEN "isJunk" THEN 1 ELSE 0 END) AS junk FROM "MythEntity";'
psql "$PSQL_URL" -c 'SELECT "junkReason", COUNT(*) FROM "MythEntity" WHERE "isJunk"=true GROUP BY 1 ORDER BY 2 DESC;'
psql "$PSQL_URL" -c 'SELECT kind, COUNT(*) FROM "MythEntity" GROUP BY 1 ORDER BY 2 DESC;'
psql "$PSQL_URL" -c 'SELECT e.kind, AVG(s.magic), MIN(s.magic), MAX(s.magic) FROM "MythEntity" e JOIN "DerivedStats" s ON s."entityQid"=e.qid WHERE e."isJunk"=false GROUP BY 1 ORDER BY 1;'
```

Endpoint sanity:

- `GET http://localhost:3000/api/entities?page=1&pageSize=20`
- `GET http://localhost:3000/api/entities?q=zeus`
- `GET http://localhost:3000/api/entities?includeJunk=1&page=1&pageSize=20`
- `GET http://localhost:3000/api/entities/Q...`
