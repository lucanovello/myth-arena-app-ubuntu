import "dotenv/config";

export const CONFIG = {
  userAgent: process.env.WIKIDATA_USER_AGENT || "",
  wdqsPageSize: parseInt(process.env.WDQS_PAGE_SIZE || "1500", 10),
  topMythologies: parseInt(process.env.WDQS_TOP_MYTHOLOGIES || "12", 10),
  enrichBatchSize: parseInt(process.env.ENRICH_BATCH_SIZE || "50", 10),
  enrichConcurrency: parseInt(process.env.ENRICH_CONCURRENCY || "3", 10),
};

export function requireUserAgent() {
  if (!CONFIG.userAgent.trim()) {
    throw new Error("Missing WIKIDATA_USER_AGENT in .env");
  }
}
