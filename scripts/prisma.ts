import "dotenv/config";
import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";

const connectionString = process.env.DATABASE_URL;
if (!connectionString) {
  throw new Error("Missing DATABASE_URL in .env");
}

// IMPORTANT: PrismaPg expects a direct Postgres connection string (postgresql://...)
// not a Prisma Accelerate URL (prisma://...). :contentReference[oaicite:2]{index=2}
const adapter = new PrismaPg({ connectionString });

export const prisma = new PrismaClient({ adapter });
