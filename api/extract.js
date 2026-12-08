import { geminiJSON } from "../lib/gemini.js";
import { EXTRACT_SYSTEM } from "../lib/prompts.js";
import { allowHourly, allowToday } from "../lib/limit.js";
import { clientIp, readBody, send } from "../lib/http.js";

const s = (v, n) => (typeof v === "string" ? v.trim().slice(0, n) : "");
const list = (v, n, len) => (Array.isArray(v) ? v.filter((x) => typeof x === "string" && x.trim()).slice(0, n).map((x) => x.trim().slice(0, len)) : []);
const IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);

/** Turn a pasted caption or a screenshot into a recipe card, place, workout or note. */
export default async function handler(req, res) {
  if (req.method !== "POST") return send(res, 405, { error: "Use POST." });
  try {
    if (!(await allowHourly("extract", clientIp(req), 40))) return send(res, 429, { error: "That's a lot for one hour. Try again in a bit." });
    if (!(await allowToday("ai", Number(process.env.AI_CALLS_PER_DAY || 500)))) return send(res, 429, { error: "Reelief hit its daily AI limit. Try again tomorrow!" });
    const body = await readBody(req, 4_000_000);
    const text = s(body.text, 6000);
    const image = body.image && IMAGE_TYPES.has(body.image.mimeType) && typeof body.image.base64 === "string" ? body.image : null;
    if (!text && !image) return send(res, 400, { error: "Paste a caption or add a screenshot." });

    const parts = [];
    if (body.category) parts.push({ text: `Category hint: ${s(body.category, 20)}` });
    if (text) parts.push({ text: `Caption:\n${text}` });
    if (image) parts.push({ image: { mimeType: image.mimeType, base64: image.base64 } });
    const a = await geminiJSON(EXTRACT_SYSTEM, parts);

    let item;
    if (a.kind === "recipe") item = { kind: "recipe", title: s(a.title, 100), time: s(a.time, 30), servings: s(a.servings, 30), ingredients: list(a.ingredients, 40, 120), steps: list(a.steps, 30, 400) };
    else if (a.kind === "place") item = { kind: "place", name: s(a.name, 100), area: s(a.area, 100), type: s(a.type, 40), why: s(a.why, 200) };
    else if (a.kind === "workout") item = { kind: "workout", title: s(a.title, 100), notes: s(a.notes, 300), moves: (Array.isArray(a.moves) ? a.moves : []).slice(0, 20).map((m) => ({ name: s(m?.name, 80), detail: s(m?.detail, 80) })).filter((m) => m.name) };
    else item = { kind: "note", title: s(a.title, 100), points: list(a.points, 12, 240) };
    if (!(item.title || item.name)) return send(res, 422, { error: "Couldn't find anything useful in that. Try a clearer screenshot or the full caption." });
    return send(res, 200, { item });
  } catch (e) {
    return send(res, e.status ?? 500, { error: e.status ? e.message : "Something went wrong. Try again." });
  }
}
