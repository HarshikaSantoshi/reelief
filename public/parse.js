/**
 * Reads Instagram's "Download your information" export: saved_posts.json and,
 * if present, saved_collections.json. Each save has the creator's handle, the
 * post's link and when it was saved. No captions or videos are in the export.
 */

export const UNKNOWN = "unknown creator";

const POST_URL = /instagram\.com\/(reel|reels|p|tv)\/([\w-]{5,})/i;

function findHref(obj) {
  if (!obj || typeof obj !== "object") return null;
  for (const v of Object.values(obj)) {
    if (v && typeof v === "object") {
      if (typeof v.href === "string" && POST_URL.test(v.href)) return v;
      const deeper = findHref(v);
      if (deeper) return deeper;
    }
  }
  return null;
}

function findTimestamp(obj) {
  if (!obj || typeof obj !== "object") return null;
  for (const v of Object.values(obj)) {
    if (v && typeof v === "object") {
      if (typeof v.timestamp === "number") return v.timestamp;
      const deeper = findTimestamp(v);
      if (deeper) return deeper;
    }
  }
  return null;
}

/**
 * Instagram exports double-encode text: "who’s" arrives as "whoâ\u0080\u0099s".
 * Re-read those characters as UTF-8 bytes to get the real text (and emoji) back.
 */
export function fixText(s) {
  if (typeof s !== "string" || !/[\u00c0-\u00ff][\u0080-\u00bf]/.test(s)) return s ?? "";
  if ([...s].some((c) => c.charCodeAt(0) > 255)) return s;
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(Uint8Array.from([...s].map((c) => c.charCodeAt(0))));
  } catch {
    return s;
  }
}

/** The newer export format: each save is a list of labeled values. */
function fromLabelValues(e, collection) {
  const lv = e.label_values;
  const byLabel = (name) => lv.find((x) => x?.label === name);
  const url = byLabel("URL")?.href || byLabel("URL")?.value || "";
  const m = String(url).match(POST_URL);
  if (!m) return null;
  const owner = lv.find((x) => x?.title === "Owner")?.dict?.[0]?.dict ?? [];
  const ownerField = (name) => owner.find((x) => x?.label === name)?.value ?? "";
  const handle = ownerField("Username").trim().replace(/^@/, "");
  const type = /^reel/i.test(m[1]) ? "reel" : m[1].toLowerCase();
  return {
    code: m[2],
    type,
    url: `https://www.instagram.com/${type}/${m[2]}/`,
    handle: /^[\w.]{1,40}$/.test(handle) ? handle : UNKNOWN,
    creatorName: fixText(ownerField("Name")).slice(0, 60),
    caption: fixText(byLabel("Caption")?.value ?? "").slice(0, 2200),
    savedAt: (Number(e.timestamp) || findTimestamp(e) || 0) * 1000,
    collection,
  };
}

/**
 * In the newer collections file, each entry is a collection: its name, then
 * somewhere inside, a list of saved items, each a list of labeled values that
 * starts with the post's URL. Find those lists wherever they're nested.
 */
function itemLists(node, out = []) {
  if (Array.isArray(node)) {
    if (node.some((x) => x?.label === "URL" && POST_URL.test(String(x.href ?? x.value ?? "")))) {
      out.push(node);
      return out;
    }
    node.forEach((x) => itemLists(x, out));
  } else if (node && typeof node === "object") {
    Object.values(node).forEach((v) => itemLists(v, out));
  }
  return out;
}

/** Walk an export file in order. Entries without a post link name a collection. */
function entries(json) {
  const list = Array.isArray(json) ? json : Object.values(json ?? {}).find(Array.isArray) ?? [];
  const out = [];
  let collection = null;
  for (const e of list) {
    if (Array.isArray(e?.label_values)) {
      // A saved post (newer saved_posts.json)…
      const item = fromLabelValues(e, collection);
      if (item) {
        out.push(item);
        continue;
      }
      // …or a whole collection (newer saved_collections.json).
      const name = e.label_values.find((x) => x?.label === "Name" && typeof x.value === "string")?.value;
      const coll = name ? fixText(name).trim().slice(0, 60) : typeof e?.title === "string" ? fixText(e.title).trim() : null;
      for (const lv of itemLists(e.label_values)) {
        const inner = fromLabelValues({ label_values: lv, timestamp: e.timestamp }, coll || null);
        if (inner) out.push(inner);
      }
      if (coll) collection = coll;
      continue;
    }
    const link = findHref(e?.string_map_data ?? e);
    if (!link) {
      if (typeof e?.title === "string" && e.title.trim()) collection = e.title.trim();
      continue;
    }
    const m = link.href.match(POST_URL);
    // A creator name is a plain handle, never a link (collections files list reels by link only).
    const isHandle = (v) => typeof v === "string" && /^@?[\w.]{1,40}$/.test(v.trim());
    const handle = [e.title, link.value].find(isHandle)?.trim() ?? UNKNOWN;
    out.push({
      code: m[2],
      type: /^reel/i.test(m[1]) ? "reel" : m[1].toLowerCase(),
      url: `https://www.instagram.com/${/^reel/i.test(m[1]) ? "reel" : m[1].toLowerCase()}/${m[2]}/`,
      handle: handle.replace(/^@/, "").slice(0, 40),
      savedAt: (findTimestamp(e) ?? 0) * 1000,
      collection,
    });
  }
  return out;
}

/** Merge one or more parsed export files into a map of saves keyed by post code. */
export function parseExports(files) {
  const saves = new Map();
  for (const { name, json } of files) {
    for (const item of entries(json)) {
      const prev = saves.get(item.code);
      if (prev) {
        if (item.collection) prev.collection = item.collection;
        if (prev.handle === UNKNOWN && item.handle !== UNKNOWN) prev.handle = item.handle;
        prev.caption ||= item.caption;
        prev.creatorName ||= item.creatorName;
        prev.savedAt = Math.max(prev.savedAt, item.savedAt);
      } else {
        saves.set(item.code, { ...item, collection: item.collection ?? null });
      }
    }
  }
  return [...saves.values()].sort((a, b) => b.savedAt - a.savedAt);
}
