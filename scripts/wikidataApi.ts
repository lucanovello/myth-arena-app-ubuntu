import { fetchWithRetry } from "./http";
import { CONFIG, requireUserAgent } from "./config";

export async function wbGetEntities(ids: string[]) {
  requireUserAgent();

  const url = new URL("https://www.wikidata.org/w/api.php");
  url.searchParams.set("action", "wbgetentities");
  url.searchParams.set("format", "json");
  url.searchParams.set("ids", ids.join("|"));
  url.searchParams.set("languages", "en");
  url.searchParams.set("languagefallback", "1");
  url.searchParams.set("props", "labels|descriptions|claims|sitelinks");

  const res = await fetchWithRetry(url.toString(), {
    method: "GET",
    headers: {
      "Accept": "application/json",
      "User-Agent": CONFIG.userAgent,
    },
  }, { timeoutMs: 30_000 });

  return res.json() as Promise<unknown>;
}

export function commonsFileUrl(filename: string) {
  // filename like "Some_Image.jpg"
  return `https://commons.wikimedia.org/wiki/Special:FilePath/${encodeURIComponent(filename)}`;
}
