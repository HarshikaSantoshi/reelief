/** Small helpers shared by the API routes (they run as Vercel functions). */

export function send(res, status, body) {
  res.statusCode = status;
  res.setHeader("content-type", "application/json; charset=utf-8");
  res.setHeader("cache-control", "no-store");
  res.end(JSON.stringify(body));
}

export async function readBody(req, limit = 4_400_000) {
  if (req.body && typeof req.body === "object") return req.body; // already parsed by Vercel
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw Object.assign(new Error("That export is too big to send. Try just the most recent file, or the last year of it."), { status: 413 });
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
  } catch {
    throw Object.assign(new Error("Couldn't read that request."), { status: 400 });
  }
}

export function clientIp(req) {
  return String(req.headers["x-forwarded-for"] ?? "").split(",")[0].trim() || req.socket?.remoteAddress || "unknown";
}

export const clip = (value, max) => (typeof value === "string" ? value.slice(0, max) : "");
