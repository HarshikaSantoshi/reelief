import { geminiJSON } from "../lib/gemini.js";
import { CATEGORIES, SORT_SYSTEM } from "../lib/prompts.js";
import { allowHourly, allowToday } from "../lib/limit.js";
import { clientIp, readBody, send } from "../lib/http.js";

/** Suggest a category for each creator, from their handle only. */
export default async function handler(req, res) {
  if (req.method !== "POST") return send(res, 405, { error: "Use POST." });
  try {
    if (!(await allowHourly("sort", clientIp(req), 12))) return send(res, 429, { error: "Too many sorts this hour. Try again in a bit." });
    if (!(await allowToday("ai", Number(process.env.AI_CALLS_PER_DAY || 500)))) return send(res, 429, { error: "Reelief hit its daily AI limit. Sorting by hand still works!" });
    const body = await readBody(req, 200_000);
    const creators = (Array.isArray(body.creators) ? body.creators : [])
      .filter((c) => typeof c?.handle === "string" && /^[\w.]{1,40}$/.test(c.handle))
      .slice(0, 300)
      .map((c) => ({
        handle: c.handle,
        reels: Math.max(1, Math.min(9999, Number(c.count) || 1)),
        captions: (Array.isArray(c.samples) ? c.samples : []).filter((x) => typeof x === "string").slice(0, 2).map((x) => x.slice(0, 160)),
      }));
    if (!creators.length) return send(res, 400, { error: "No creators to sort." });

    // Sorting is simple, so a lighter, faster model does it (configurable).
    const answer = await geminiJSON(SORT_SYSTEM, [{ text: JSON.stringify(creators) }], { model: process.env.GEMINI_SORT_MODEL || "gemini-3.5-flash-lite" });
    const known = new Set(creators.map((c) => c.handle.toLowerCase()));
    const out = (Array.isArray(answer.creators) ? answer.creators : [])
      .filter((c) => typeof c?.handle === "string" && known.has(c.handle.toLowerCase()))
      .map((c) => ({
        handle: c.handle,
        category: CATEGORIES.includes(c.category) ? c.category : "Other",
        confidence: Math.max(0, Math.min(1, Number(c.confidence) || 0)),
      }));
    return send(res, 200, { creators: out });
  } catch (e) {
    return send(res, e.status ?? 500, { error: e.status ? e.message : "Something went wrong. Try again." });
  }
}
