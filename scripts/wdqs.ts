import { fetchWithRetry } from "./http";
import { CONFIG, requireUserAgent } from "./config";

export async function wdqs(query: string) {
  requireUserAgent();
  const url = "https://query.wikidata.org/sparql";

  const res = await fetchWithRetry(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/sparql-query; charset=utf-8",
      "Accept": "application/sparql-results+json",
      "User-Agent": CONFIG.userAgent,
    },
    body: query,
  }, { timeoutMs: 60_000 });

  return res.json() as Promise<unknown>;
}
