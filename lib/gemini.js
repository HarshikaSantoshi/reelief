/**
 * One small wrapper around Gemini's generateContent API that always returns JSON.
 * The model is configurable with GEMINI_MODEL, since Google renames models often.
 */

const MODEL = process.env.GEMINI_MODEL || "gemini-3.5-flash";
// When the main model is overloaded, retry once, then use this lighter one.
const FALLBACK = process.env.GEMINI_FALLBACK_MODEL || "gemini-3.5-flash-lite";
const BUSY = new Set([429, 500, 503]);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/** parts: an array of { text } and/or { image: { mimeType, base64 } } */
export async function geminiJSON(system, parts, { model } = {}) {
  const main = model || MODEL;
  if (process.env.REELIEF_MOCK_AI === "1") return (await import("./mock-gemini.js")).mockGemini(system, parts);
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw Object.assign(new Error("GEMINI_API_KEY is not set."), { status: 500 });

  const request = (model) =>
    fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
      method: "POST",
      headers: { "x-goog-api-key": key, "content-type": "application/json" },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: system }] },
        contents: [
          {
            role: "user",
            parts: parts.map((p) => (p.image ? { inline_data: { mime_type: p.image.mimeType, data: p.image.base64 } } : { text: p.text })),
          },
        ],
        generationConfig: { responseMimeType: "application/json", temperature: 0.2 },
      }),
    });

  // Main model, a retry after a short pause if it's busy, then the lighter fallback.
  let res;
  let body = {};
  const tries = main === FALLBACK ? [[main, 0], [main, 2000]] : [[main, 0], [main, 1500], [FALLBACK, 0]];
  for (const [m, delay] of tries) {
    if (delay) await wait(delay);
    res = await request(m);
    body = await res.json().catch(() => ({}));
    if (res.ok || !BUSY.has(res.status)) break;
    console.warn(`[gemini] ${m} busy (${res.status}), trying again…`);
  }
  if (!res.ok) {
    console.error("[gemini]", res.status, body?.error?.message);
    throw Object.assign(new Error(BUSY.has(res.status) ? "Google's AI is very busy right now. Try again in a minute." : "The AI couldn't answer just now."), { status: 502 });
  }
  const text = (body.candidates?.[0]?.content?.parts ?? []).map((p) => p.text ?? "").join("");
  try {
    return JSON.parse(text.replace(/^```(?:json)?\s*|\s*```$/g, ""));
  } catch {
    throw Object.assign(new Error("The AI's answer wasn't valid JSON."), { status: 502 });
  }
}
