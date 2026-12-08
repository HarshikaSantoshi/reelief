/**
 * Rate limits, so a public post can't burn through the OpenAI and Daytona credits.
 * Uses Upstash Redis over its REST API when configured (works across serverless
 * instances); otherwise falls back to a per-instance counter.
 */

const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
const memory = new Map();

async function incr(key, windowSeconds) {
  if (!url || !token) {
    const now = Date.now();
    const entry = memory.get(key);
    if (!entry || entry.until < now) {
      memory.set(key, { count: 1, until: now + windowSeconds * 1000 });
      return 1;
    }
    entry.count++;
    return entry.count;
  }
  try {
    const res = await fetch(`${url}/pipeline`, {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify([
        ["INCR", key],
        ["EXPIRE", key, String(windowSeconds), "NX"],
      ]),
    });
    if (!res.ok) return 1;
    const [first] = await res.json();
    return Number(first?.result ?? 1);
  } catch {
    return 1; // never block people because the limiter itself had a hiccup
  }
}

/** A daily cap across everyone, so a public post can't run up the AI bill. */
export async function allowToday(name, perDay) {
  const n = await incr(`reelief:${name}:day:${new Date().toISOString().slice(0, 10)}`, 86400);
  return n <= perDay;
}

/** A general hourly limit per visitor for one kind of request. */
export async function allowHourly(name, ip, perHour) {
  const n = await incr(`reelief:${name}:${ip}:${new Date().toISOString().slice(0, 13)}`, 3600);
  return n <= perHour;
}
