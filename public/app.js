import { parseExports, UNKNOWN } from "/parse.js";

const $ = (s, root = document) => root.querySelector(s);
const CATEGORIES = ["Recipes", "Workouts", "Places", "Style", "Learn", "Funny", "Other"];
const KEY = "reelief:v1";

// ---------------------------------------------------------------------------
// state lives in this browser only

// Your saves live in this browser's IndexedDB: unlike localStorage (about 5 MB),
// it comfortably holds tens of thousands of saves with their captions.
let state = { saves: {}, creators: {}, sample: false };

function db() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open("reelief", 1);
    req.onupgradeneeded = () => req.result.createObjectStore("kv");
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function dbGet(key) {
  const d = await db();
  return new Promise((resolve, reject) => {
    const r = d.transaction("kv").objectStore("kv").get(key);
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

async function dbSet(key, value) {
  const d = await db();
  return new Promise((resolve, reject) => {
    const tx = d.transaction("kv", "readwrite");
    tx.objectStore("kv").put(value, key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function load() {
  try {
    const stored = await dbGet(KEY);
    if (stored) return stored;
  } catch {}
  // Move over anything saved by the older localStorage version.
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const old = JSON.parse(raw);
      localStorage.removeItem(KEY);
      return old;
    }
  } catch {}
  return { saves: {}, creators: {}, sample: false };
}

// Saving is batched: many quick taps become one write, a moment later.
let saveTimer;
let saveFailedOnce = false;
function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(writeNow, 400);
}

function writeNow() {
  clearTimeout(saveTimer);
  dbSet(KEY, state).catch(() => {
    if (!saveFailedOnce) {
      saveFailedOnce = true;
      alert("Your browser wouldn't save Reelief's progress (private browsing blocks it). Sorting still works, but only for this visit.");
    }
  });
}
addEventListener("pagehide", writeNow);
addEventListener("visibilitychange", () => document.visibilityState === "hidden" && writeNow());

const plural = (n, word) => `${n.toLocaleString()} ${word}${n === 1 ? "" : "s"}`;

const saves = () => Object.values(state.saves);
const byStatus = (s) => saves().filter((x) => x.status === s);

// ---------------------------------------------------------------------------
// import

async function importFiles(files) {
  const parsed = [];
  for (const f of files) {
    try {
      parsed.push({ name: f.name, json: JSON.parse(await f.text()) });
    } catch {
      alert(`${f.name} isn't a JSON file, so it was skipped. Use saved_posts.json and saved_collections.json from your export's "saved" folder.`);
    }
  }
  if (!parsed.length) return;
  const found = parseExports(parsed);
  if (!found.length) {
    alert("No saved posts found in that file. Look in your export's your_instagram_activity/saved/ folder for saved_posts.json and saved_collections.json.");
    return;
  }
  merge(found, false);
}

function merge(found, sample) {
  if (sample !== state.sample && saves().length) state = { saves: {}, creators: {}, sample };
  state.sample = sample;
  for (const f of found) {
    const prev = state.saves[f.code];
    if (prev) {
      // A second file can fill in what the first lacked: the creator's name, or the collection.
      if (prev.handle === UNKNOWN && f.handle !== UNKNOWN) prev.handle = f.handle;
      if (f.collection) {
        prev.collection = f.collection;
        if (!prev.category && prev.status === "new") prev.category = f.collection;
      }
      prev.savedAt = Math.max(prev.savedAt, f.savedAt);
    } else {
      // Reels you already filed in a collection start out in a category with that name.
      state.saves[f.code] = { ...f, caption: (f.caption ?? "").slice(0, 2200), status: "new", category: f.collection ?? null, note: null, unsaved: false };
    }
  }
  // Rebuild the creator list from what the saves say now.
  const handles = new Set(saves().map((x) => x.handle));
  for (const h of handles) if (!state.creators[h]) state.creators[h] = { category: null, suggested: null, confidence: 0 };
  for (const h of Object.keys(state.creators)) if (!handles.has(h)) delete state.creators[h];
  save();
  const missingNames = saves().filter((x) => x.handle === UNKNOWN).length;
  if (missingNames) {
    alert(`${missingNames} saves don't have a creator name yet. That's normal for saved_collections.json: also import saved_posts.json (same "saved" folder) and the names will fill in.`);
  }
  openApp(saves().some((s) => state.creators[s.handle]?.category) ? "triage" : "sort");
}

const drop = $("#drop");
$("#file").addEventListener("change", (e) => importFiles([...e.target.files]));
drop.addEventListener("keydown", (e) => (e.key === "Enter" || e.key === " ") && $("#file").click());
for (const t of ["dragenter", "dragover"]) drop.addEventListener(t, (e) => (e.preventDefault(), drop.classList.add("over")));
for (const t of ["dragleave", "drop"]) drop.addEventListener(t, () => drop.classList.remove("over"));
drop.addEventListener("drop", (e) => {
  e.preventDefault();
  importFiles([...e.dataTransfer.files]);
});
$("#sample").addEventListener("click", async () => {
  const [posts, collections] = await Promise.all(["saved_posts.json", "saved_collections.json"].map(async (n) => ({ name: n, json: await (await fetch(`/samples/${n}`)).json() })));
  merge(parseExports([posts, collections]), true);
});
$("#add-more").addEventListener("click", () => {
  $("#app").hidden = true;
  $("#start").hidden = false;
});
$("#reset").addEventListener("click", () => {
  if (!confirm("Clear all your saves, lists and progress from this browser?")) return;
  state = { saves: {}, creators: {}, sample: false };
  writeNow();
  try {
    localStorage.removeItem(KEY);
  } catch {}
  $("#app").hidden = true;
  $("#start").hidden = false;
  $("#progress").hidden = true;
});

// ---------------------------------------------------------------------------
// tabs

let tab = "sort";

function openApp(which = tab) {
  $("#start").hidden = true;
  $("#app").hidden = false;
  show(which);
}

function show(which) {
  tab = which;
  document.querySelectorAll(".tabs button").forEach((b) => b.setAttribute("aria-selected", String(b.dataset.tab === which)));
  for (const name of ["sort", "triage", "lists", "unsave"]) $(`#tab-${name}`).hidden = name !== which;
  ({ sort: renderSort, triage: renderTriage, lists: renderLists, unsave: renderUnsave })[which]();
  renderCounts();
}

document.querySelectorAll(".tabs button").forEach((b) =>
  b.addEventListener("click", () => {
    show(b.dataset.tab);
    scrollTo({ top: 0 });
  }),
);

function renderCounts() {
  const all = saves();
  const counts = {
    new: all.filter((s) => s.status === "new" || s.status === "later").length,
    kept: all.filter((s) => s.status === "kept").length,
    toUnsave: all.filter((s) => s.status === "done" && !s.unsaved).length,
  };
  document.querySelectorAll("[data-count]").forEach((c) => (c.textContent = counts[c.dataset.count] || ""));
  const sorted = all.filter((s) => s.status === "kept" || s.status === "done").length;
  $("#progress").hidden = false;
  $("#progress").textContent = `${sorted} of ${all.length} sorted${state.sample ? " · sample" : ""}`;
}

const el = (tag, cls, text) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
};

const post = async (path, body) => {
  const res = await fetch(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || (res.status === 504 ? "Google's AI is slow right now. Try again in a minute." : "Something went wrong. Try again."));
  return data;
};

// ---------------------------------------------------------------------------
// bulk: mark a whole collection or creator as done

function markAllDone(match, label) {
  const hit = saves().filter((s) => match(s) && s.status !== "done");
  if (!hit.length) return;
  if (!confirm(`Mark all ${hit.length} from ${label} as done? They'll go to your Unsave list.`)) return;
  for (const s of hit) s.status = "done";
  save();
  renderSort();
  renderCounts();
  $("#sort-msg").className = "msg";
  $("#sort-msg").textContent = `${hit.length} from ${label} moved to Unsave.`;
}

// ---------------------------------------------------------------------------
// sort creators

// One pass over the saves gives everything the creator list needs.
function creatorIndex() {
  const by = new Map();
  for (const x of saves()) {
    let c = by.get(x.handle);
    if (!c) by.set(x.handle, (c = { handle: x.handle, count: 0, open: 0, name: "", samples: [] }));
    c.count++;
    if (x.status !== "done") c.open++;
    if (!c.name && x.creatorName) c.name = x.creatorName;
    if (x.caption && c.samples.length < 2) c.samples.push(x.caption.replace(/\s+/g, " ").slice(0, 160));
  }
  return [...by.values()].sort((a, b) => b.count - a.count).map((c) => ({ ...c, ...state.creators[c.handle] }));
}
const creatorList = creatorIndex;

function setCreator(handle, category) {
  state.creators[handle].category = category;
  // Reels already in one of your collections keep that collection as their category.
  for (const s of saves()) if (s.handle === handle && s.status !== "done" && !s.collection) s.category = category;
  save();
}

let creatorsShown = 80;

function renderSort() {
  renderCollections();
  const ul = $("#creators");
  ul.replaceChildren();
  const list = creatorIndex();
  $("#apply-all").hidden = !list.some((c) => c.suggested && !c.category);
  for (const c of list.slice(0, creatorsShown)) ul.append(creatorRow(c));
  if (list.length > creatorsShown) {
    const more = el("button", "btn ghost", `Show more creators (${list.length - creatorsShown} left)`);
    more.type = "button";
    more.addEventListener("click", () => {
      creatorsShown += 120;
      renderSort();
    });
    const li = el("li");
    li.append(more);
    ul.append(li);
  }
}

function creatorRow(c) {
  const li = el("li", "creator");
  li.append(el("span", "avatar", c.handle === UNKNOWN ? "?" : c.handle[0]?.toUpperCase() ?? "?"));
  const name = el("div", "creator-name", c.handle === UNKNOWN ? "Creator not in this file " : `@${c.handle} `);
  name.append(el("small", "", `${c.name ? `${c.name} · ` : ""}${plural(c.count, "save")}${c.suggested && !c.category ? ` · AI thinks ${c.suggested}` : ""}`));
  li.append(name);
  const chips = el("div", "chips");
  for (const cat of CATEGORIES) {
    const b = el("button", `chip${c.suggested === cat ? " suggested" : ""}`, cat);
    b.type = "button";
    b.setAttribute("aria-pressed", String(c.category === cat));
    b.addEventListener("click", () => {
      const next = c.category === cat ? null : cat;
      setCreator(c.handle, next);
      c.category = next;
      // Update just this row, not the whole list.
      chips.querySelectorAll(".chip").forEach((x) => x.setAttribute("aria-pressed", String(x.textContent === next)));
      renderCounts();
    });
    chips.append(b);
  }
  li.append(chips);
  if (c.open && c.handle !== UNKNOWN) {
    const bulk = el("button", "link bulk", `Done with all ${c.open} from @${c.handle}`);
    bulk.type = "button";
    bulk.addEventListener("click", () => markAllDone((s) => s.handle === c.handle, `@${c.handle}`));
    li.append(bulk);
  }
  return li;
}

function renderCollections() {
  const groups = {};
  for (const s of saves()) if (s.collection) (groups[s.collection] ??= []).push(s);
  const names = Object.keys(groups).sort((a, b) => groups[b].length - groups[a].length);
  $("#collections-box").hidden = !names.length;
  const ul = $("#collections");
  ul.replaceChildren();
  for (const name of names) {
    const all = groups[name];
    const open = all.filter((s) => s.status !== "done").length;
    const li = el("li", "folder");
    const label = el("div", "creator-name", `📁 ${name} `);
    label.append(el("small", "", open ? `${plural(all.length, "save")} · ${open.toLocaleString()} not done` : `${plural(all.length, "save")} · all done`));
    li.append(label);
    if (open) {
      const b = el("button", "btn ghost small", "Clear this whole collection");
      b.type = "button";
      b.addEventListener("click", () => markAllDone((s) => s.collection === name, `"${name}"`));
      li.append(b);
    }
    ul.append(li);
  }
}

$("#suggest").addEventListener("click", async (e) => {
  const button = e.currentTarget;
  button.disabled = true;
  const msg = $("#sort-msg");
  msg.className = "msg";
  // Your top 300 creators that don't have a suggestion or category yet, 50 at a time, two batches at once.
  const all = creatorIndex()
    .filter((c) => c.handle !== UNKNOWN)
    .slice(0, 300)
    .filter((c) => !c.suggested && !c.category)
    .map(({ handle, count, samples }) => ({ handle, count, samples }));
  if (!all.length) {
    msg.textContent = "Your top creators all have suggestions already. Tap to confirm, or use them all.";
    button.disabled = false;
    return;
  }
  const batches = [];
  for (let i = 0; i < all.length; i += 50) batches.push(all.slice(i, i + 50));
  let n = 0;
  let done = 0;
  let failure = null;
  msg.textContent = `Reading the room… 0 of ${all.length} creators`;
  const runner = async () => {
    while (batches.length && !failure) {
      const batch = batches.shift();
      try {
        const { creators } = await post("/api/sort", { creators: batch });
        for (const c of creators) {
          const mine = state.creators[c.handle] ?? state.creators[Object.keys(state.creators).find((h) => h.toLowerCase() === c.handle.toLowerCase())];
          if (mine && c.confidence >= 0.5) {
            mine.suggested = c.category;
            mine.confidence = c.confidence;
            n++;
          }
        }
        done += batch.length;
        msg.textContent = `Reading the room… ${done} of ${all.length} creators`;
        save();
        renderSort();
      } catch (err) {
        failure = err;
      }
    }
  };
  try {
    await Promise.all([runner(), runner()]);
    if (failure) throw failure;
    msg.textContent = n ? `Suggested a category for ${n} creators (dashed). Tap to confirm, or use them all.` : "No confident guesses this time. Sorting by hand works too!";
  } catch (err) {
    msg.className = "msg error";
    msg.textContent = done ? `${err.message} (Got through ${done} of ${all.length}; tap again to pick up where it left off.)` : err.message;
  } finally {
    button.disabled = false;
  }
});

$("#apply-all").addEventListener("click", () => {
  for (const c of creatorList()) if (c.suggested && !c.category) setCreator(c.handle, c.suggested);
  renderSort();
  renderCounts();
  $("#sort-msg").textContent = "Done. Head to Triage to go through them.";
});

// ---------------------------------------------------------------------------
// triage

let history = [];

function nextUp() {
  const fresh = byStatus("new");
  if (fresh.length) return { item: fresh[0], left: fresh.length, later: false };
  const later = byStatus("later");
  return later.length ? { item: later[0], left: later.length, later: true } : null;
}

function renderTriage() {
  const wrap = $("#card-wrap");
  wrap.replaceChildren();
  const up = nextUp();
  if (!up) {
    const empty = el("div", "empty");
    empty.append(el("p", "big", "All sorted. ✦"), el("p", "muted", `${byStatus("kept").length} kept, ${byStatus("done").length} ready to unsave.`));
    const go = el("button", "btn", "See your lists");
    go.type = "button";
    go.style.marginTop = "1rem";
    go.addEventListener("click", () => show("lists"));
    empty.append(go);
    wrap.append(empty);
    return;
  }
  const s = up.item;
  const card = el("article", "card");
  const head = el("div", "card-head");
  const who = el("strong", "", s.handle === UNKNOWN ? "A saved reel" : `@${s.handle}`);
  head.append(who, el("span", "when", `${up.later ? "From your later pile · " : ""}saved ${s.savedAt ? new Date(s.savedAt).toLocaleDateString(undefined, { month: "short", year: "numeric" }) : ""}`));
  card.append(head);

  if (state.sample) {
    const ph = el("div", "placeholder");
    ph.append(el("span", "play", "▶"), el("strong", "", `A reel from @${s.handle}`), el("span", "muted", "Sample mode: with your own export, the real reel plays here."));
    card.append(ph);
  } else {
    const frame = el("iframe", "embed");
    frame.src = `${s.url}embed/`;
    frame.title = `Saved post from @${s.handle}`;
    frame.loading = "lazy";
    frame.setAttribute("allowfullscreen", "");
    card.append(frame);
  }

  const foot = el("div", "card-foot");
  if (s.caption) {
    const cap = el("p", "caption-preview", s.caption.replace(/\s+/g, " ").slice(0, 180) + (s.caption.length > 180 ? "…" : ""));
    foot.append(cap);
  }
  const chips = el("div", "chips");
  const options = [...new Set([s.collection, s.category, ...CATEGORIES].filter(Boolean))];
  for (const cat of options) {
    const b = el("button", `chip${cat === s.collection ? " mine" : ""}`, cat === s.collection ? `📁 ${cat}` : cat);
    b.dataset.cat = cat;
    b.type = "button";
    b.setAttribute("aria-pressed", String(s.category === cat));
    b.addEventListener("click", () => {
      s.category = s.category === cat ? null : cat;
      save();
      chips.querySelectorAll(".chip").forEach((c) => c.setAttribute("aria-pressed", String(c.dataset.cat === s.category)));
    });
    chips.append(b);
  }
  const open = el("a", "open", "Open in Instagram ↗");
  open.href = s.url;
  open.target = "_blank";
  open.rel = "noreferrer";
  foot.append(chips, open);
  card.append(foot);
  wrap.append(card);

  const decide = el("div", "decide");
  const mk = (cls, label, fn) => {
    const b = el("button", `btn ${cls}`, label);
    b.type = "button";
    b.addEventListener("click", fn);
    return b;
  };
  decide.append(
    mk("done", "← Done", () => decideOn(s, "done", card, "fly-left")),
    mk("later", "Later", () => decideOn(s, "later", card, "fly-up")),
    mk("keep", "Keep →", () => decideOn(s, "kept", card, "fly-right")),
  );
  wrap.append(decide);
  const hint = el("p", "hint", `${up.left} to go · swipe the top of the card, or use ← ↑ → keys`);
  if (history.length) {
    const undo = el("button", "link", "Undo");
    undo.type = "button";
    undo.style.marginLeft = "0.6rem";
    undo.addEventListener("click", undoLast);
    hint.append(undo);
  }
  wrap.append(hint);
  swipe(head, card, s);
  // Keep the card's swipe area clear of the sticky tab bar.
  requestAnimationFrame(() => {
    const tabsBottom = $(".tabs").getBoundingClientRect().bottom;
    const top = card.getBoundingClientRect().top;
    if (top < tabsBottom + 8) scrollBy({ top: top - tabsBottom - 12 });
  });
}

function decideOn(s, status, card, fly) {
  if (status === "kept" && !s.category) s.category = s.collection ?? "Other";
  history.push({ code: s.code, status: s.status, category: s.category });
  s.status = status;
  save();
  card.classList.add(fly);
  setTimeout(() => {
    renderTriage();
    renderCounts();
  }, matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 230);
}

function undoLast() {
  const last = history.pop();
  if (!last) return;
  Object.assign(state.saves[last.code], { status: last.status, category: last.category });
  save();
  renderTriage();
  renderCounts();
}

function swipe(handle, card, s) {
  let x0 = null;
  let y0 = null;
  handle.addEventListener("pointerdown", (e) => {
    x0 = e.clientX;
    y0 = e.clientY;
    handle.setPointerCapture(e.pointerId);
  });
  handle.addEventListener("pointermove", (e) => {
    if (x0 === null) return;
    card.style.transform = `translate(${e.clientX - x0}px, ${Math.min(0, e.clientY - y0)}px) rotate(${(e.clientX - x0) / 25}deg)`;
  });
  handle.addEventListener("pointerup", (e) => {
    if (x0 === null) return;
    const dx = e.clientX - x0;
    const dy = e.clientY - y0;
    card.style.transform = "";
    x0 = null;
    if (dx > 90) decideOn(s, "kept", card, "fly-right");
    else if (dx < -90) decideOn(s, "done", card, "fly-left");
    else if (dy < -90) decideOn(s, "later", card, "fly-up");
  });
}

addEventListener("keydown", (e) => {
  if (tab !== "triage" || $("#app").hidden || e.target.closest("input, textarea")) return;
  const card = $(".card");
  const up = nextUp();
  if (!card || !up) return;
  if (e.key === "ArrowRight") decideOn(up.item, "kept", card, "fly-right");
  else if (e.key === "ArrowLeft") decideOn(up.item, "done", card, "fly-left");
  else if (e.key === "ArrowUp") (e.preventDefault(), decideOn(up.item, "later", card, "fly-up"));
  else if ((e.metaKey || e.ctrlKey) && e.key === "z") undoLast();
});

// ---------------------------------------------------------------------------
// lists

let listCat = null;
let groupBy = "category";

document.querySelectorAll("[data-group]").forEach((b) =>
  b.addEventListener("click", () => {
    groupBy = b.dataset.group;
    listCat = null;
    document.querySelectorAll("[data-group]").forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
    renderLists();
  }),
);

const groupOf = (s) => (groupBy === "creator" ? s.handle : s.category);

function renderLists() {
  const kept = byStatus("kept");
  const cats =
    groupBy === "creator"
      ? [...new Set(kept.map((s) => s.handle))].sort((a, b) => kept.filter((s) => s.handle === b).length - kept.filter((s) => s.handle === a).length)
      : (() => {
          const counts = new Map();
          for (const s of kept) counts.set(s.category ?? "Other", (counts.get(s.category ?? "Other") ?? 0) + 1);
          return [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([c]) => c);
        })();
  const bar = $("#list-cats");
  bar.replaceChildren();
  if (!cats.includes(listCat)) listCat = cats[0] ?? null;
  for (const c of cats) {
    const b = el("button", "chip", `${groupBy === "creator" ? "@" : ""}${c} · ${kept.filter((s) => groupOf(s) === c).length}`);
    b.type = "button";
    b.setAttribute("aria-selected", String(c === listCat));
    b.addEventListener("click", () => {
      listCat = c;
      renderLists();
    });
    bar.append(b);
  }
  const list = $("#list");
  list.replaceChildren();
  $("#copy-list").hidden = !listCat;
  if (!listCat) {
    const empty = el("div", "empty");
    empty.append(el("p", "big", "Nothing kept yet."), el("p", "muted", "Keep a few reels in Triage and they'll land here, sorted."));
    list.append(empty);
    return;
  }
  const shown = kept.filter((x) => groupOf(x) === listCat);
  if (groupBy === "creator" && shown.length > 1) {
    list.append(el("p", "group-tip", `Make this a real collection in Instagram: open Saved → ⋯ → Select, tap these ${shown.length} reels from @${listCat}, then add them to a new collection called "${listCat}".`));
  }
  for (const s of shown) list.append(itemCard(s));
}

function itemCard(s) {
  const box = el("article", "item");
  const head = el("div", "item-head");
  head.append(el("span", "meta", `@${s.handle}`));
  const open = el("a", "meta", "Open reel ↗");
  open.href = s.url;
  open.target = "_blank";
  open.rel = "noreferrer";
  head.append(open);
  box.append(head);

  if (s.note) box.append(renderNote(s.note));
  else if (s.caption) box.append(el("p", "caption-preview", s.caption.replace(/\s+/g, " ").slice(0, 140) + (s.caption.length > 140 ? "…" : "")));
  else box.append(el("p", "muted", "Add the caption or a screenshot, and it becomes a tidy card."));

  const actions = el("div", "item-actions");
  const add = el("button", "btn small", s.note ? "Redo details" : "✦ Add details");
  add.type = "button";
  add.addEventListener("click", () => {
    if (box.querySelector(".details-form")) return;
    box.append(detailsForm(s, box));
  });
  const done = el("button", "btn ghost small", "Done with it");
  done.type = "button";
  done.addEventListener("click", () => {
    s.status = "done";
    save();
    renderLists();
    renderCounts();
  });
  actions.append(add, done);
  box.append(actions);
  return box;
}

function renderNote(n) {
  const frag = document.createDocumentFragment();
  if (n.kind === "recipe") {
    frag.append(el("h3", "", n.title));
    const meta = [n.time, n.servings && `serves ${n.servings}`].filter(Boolean).join(" · ");
    if (meta) frag.append(el("p", "meta", meta));
    if (n.ingredients.length) {
      const ul = el("ul");
      n.ingredients.forEach((i) => ul.append(el("li", "", i)));
      frag.append(ul);
    }
    if (n.steps.length) {
      const ol = el("ol");
      n.steps.forEach((i) => ol.append(el("li", "", i)));
      frag.append(ol);
    }
  } else if (n.kind === "place") {
    frag.append(el("h3", "", n.name));
    frag.append(el("p", "meta", [n.type, n.area].filter(Boolean).join(" · ")));
    if (n.why) frag.append(el("p", "", n.why));
    const map = el("a", "meta", "Find on Google Maps ↗");
    map.href = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent([n.name, n.area].filter(Boolean).join(", "))}`;
    map.target = "_blank";
    map.rel = "noreferrer";
    frag.append(map);
  } else if (n.kind === "workout") {
    frag.append(el("h3", "", n.title));
    const ul = el("ul");
    n.moves.forEach((m) => ul.append(el("li", "", m.detail ? `${m.name}: ${m.detail}` : m.name)));
    frag.append(ul);
    if (n.notes) frag.append(el("p", "meta", n.notes));
  } else {
    frag.append(el("h3", "", n.title));
    const ul = el("ul");
    (n.points ?? []).forEach((p) => ul.append(el("li", "", p)));
    frag.append(ul);
  }
  return frag;
}

const MUSE_ASK = {
  Recipes: "Turn this reel into a recipe: the dish name, ingredients with amounts, and numbered steps.",
  Places: "What place is this reel about? Give me its name, neighborhood and city, and why it's worth going.",
  Workouts: "Turn this reel into a workout: each move with its sets, reps or time.",
};

function museButton(s, ta) {
  const b = el("button", "btn ghost small", "Ask Muse first");
  b.type = "button";
  b.title = "Copies a prompt for Meta's Muse, which can watch the reel";
  b.addEventListener("click", async () => {
    const cat = String(s.category ?? "");
    const kind = MUSE_ASK[cat] ? cat : /food|recipe|cook|bak|eat|meal/i.test(cat) ? "Recipes" : /gym|workout|fit|yoga|run/i.test(cat) ? "Workouts" : /place|travel|trip|cafe|london|nyc|sf|city/i.test(cat) ? "Places" : "";
    const ask = MUSE_ASK[kind] ?? "Summarize this reel in a few key points I can save.";
    try {
      await navigator.clipboard.writeText(`${ask} ${s.url}`);
      b.textContent = "Copied ✓ Paste it to Muse";
    } catch {
      b.textContent = "Couldn't copy";
    }
    ta.placeholder = "Paste Muse's answer (or the caption) here…";
    setTimeout(() => (b.textContent = "Ask Muse first"), 2500);
  });
  return b;
}

function detailsForm(s, box) {
  const form = el("form", "details-form");
  const ta = el("textarea");
  ta.placeholder = "Paste the caption here…";
  if (s.caption) ta.value = s.caption; // already in the export: one tap to make the card
  const shotLabel = el("label", "shot", "📷 Or add a screenshot");
  const file = el("input");
  file.type = "file";
  file.accept = "image/*";
  file.className = "sr-only";
  shotLabel.prepend(file);
  const status = el("span", "meta");
  file.addEventListener("change", () => (status.textContent = file.files[0] ? `Added: ${file.files[0].name}` : ""));
  const go = el("button", "btn small", "Make it a card");
  go.type = "submit";
  const msg = el("p", "msg");
  const muse = el("p", "muted small");
  muse.append("Captions miss what's said in the video. Meta's Muse on Instagram can watch it: ");
  muse.append(museButton(s, ta));
  muse.append(el("span", "", " then paste its prompt in a Muse chat (or share the reel to Muse), and paste the answer below."));
  form.append(muse, ta, shotLabel, status, go, msg);
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!ta.value.trim() && !file.files[0]) {
      msg.className = "msg error";
      msg.textContent = "Paste a caption or add a screenshot first.";
      return;
    }
    go.disabled = true;
    msg.className = "msg";
    msg.textContent = "Reading it…";
    try {
      const image = file.files[0] ? await shrink(file.files[0]) : null;
      const { item } = await post("/api/extract", { category: s.category, text: ta.value, image });
      s.note = item;
      save();
      renderLists();
    } catch (err) {
      msg.className = "msg error";
      msg.textContent = err.message;
      go.disabled = false;
    }
  });
  return form;
}

/** Resize a screenshot in the browser before it's sent (smaller and faster). */
async function shrink(fileObj) {
  const bmp = await createImageBitmap(fileObj);
  const scale = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
  const c = document.createElement("canvas");
  c.width = Math.round(bmp.width * scale);
  c.height = Math.round(bmp.height * scale);
  c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
  const dataUrl = c.toDataURL("image/jpeg", 0.85);
  return { mimeType: "image/jpeg", base64: dataUrl.split(",")[1] };
}

$("#copy-list").addEventListener("click", async () => {
  const lines = [groupBy === "creator" ? `Saved from @${listCat}` : `${listCat} I saved`, ""];
  for (const s of byStatus("kept").filter((x) => groupOf(x) === listCat)) {
    const n = s.note;
    if (!n) lines.push(`- ${s.url}`);
    else if (n.kind === "recipe") lines.push(`- ${n.title}${n.time ? ` (${n.time})` : ""}: ${n.ingredients.join(", ")} · ${s.url}`);
    else if (n.kind === "place") lines.push(`- ${n.name}${n.area ? `, ${n.area}` : ""}${n.why ? `: ${n.why}` : ""} · ${s.url}`);
    else if (n.kind === "workout") lines.push(`- ${n.title}: ${n.moves.map((m) => m.name).join(", ")} · ${s.url}`);
    else lines.push(`- ${n.title} · ${s.url}`);
  }
  try {
    await navigator.clipboard.writeText(lines.join("\n"));
    $("#copy-list").textContent = "Copied ✓";
  } catch {
    $("#copy-list").textContent = "Couldn't copy";
  }
  setTimeout(() => ($("#copy-list").textContent = "Copy this list"), 1800);
});

// ---------------------------------------------------------------------------
// unsave

// An unsave run: Reelief opens each reel in a new tab; you tap the bookmark
// yourself, close the tab, and press Enter here for the next one. Nothing on
// Instagram is automated. (Reusing one tab isn't reliable: Instagram cuts the
// link between tabs for security.)
let run = null;

function runQueue() {
  return byStatus("done").filter((s) => !s.unsaved);
}

function openInRunTab(s) {
  window.open(s.url, "_blank", "noopener");
}

// When you come back from the Instagram tab, "Unsaved, next" is ready for Enter.
addEventListener("focus", () => {
  if (run) $("#run-next")?.focus();
});

function renderRun() {
  const box = $("#run");
  const queue = runQueue();
  box.replaceChildren();
  if (!run || !queue.length) {
    box.classList.remove("active");
    if (run && !queue.length) {
      run = null;
      box.append(el("p", "run-now", "All unsaved. Your Saved tab thanks you. ✦"));
      return;
    }
    run = null;
    if (!queue.length) {
      box.hidden = true;
      return;
    }
    box.hidden = false;
    const start = el("button", "btn", `▶ Start an unsave run (${queue.length})`);
    start.type = "button";
    start.addEventListener("click", () => {
      run = { code: queue[0].code, total: queue.length, done: 0 };
      openInRunTab(queue[0]);
      renderRun();
    });
    box.append(start, el("p", "muted small", "Each reel opens in a new tab. Tap the bookmark there, close the tab (Ctrl + W), and press Enter here for the next one."));
    return;
  }
  box.hidden = false;
  box.classList.add("active");
  const current = state.saves[run.code] ?? queue[0];
  const position = Math.min(run.total, run.done + (run.skipped?.length ?? 0) + 1);
  box.append(el("p", "run-now", `Now: @${current.handle} · ${position} of ${run.total}`));
  const row = el("div", "row");
  const next = el("button", "btn", "✓ Unsaved, next");
  next.type = "button";
  next.id = "run-next";
  next.addEventListener("click", () => {
    current.unsaved = true;
    save();
    run.done++;
    advanceRun();
  });
  const skip = el("button", "btn ghost", "Skip");
  skip.type = "button";
  skip.addEventListener("click", () => {
    run.skipped = [...(run.skipped ?? []), current.code];
    advanceRun();
  });
  const reopen = el("button", "link", "Reopen");
  reopen.type = "button";
  reopen.addEventListener("click", () => openInRunTab(current));
  const stop = el("button", "link", "Stop");
  stop.type = "button";
  stop.addEventListener("click", () => {
    run = null;
    renderUnsave();
  });
  row.append(next, skip, reopen, stop);
  box.append(row, el("p", "muted small", "Tap the bookmark on Instagram, close that tab (Ctrl + W), then press Enter here."));
  next.focus({ preventScroll: true });
}

function advanceRun() {
  const queue = runQueue().filter((s) => !(run.skipped ?? []).includes(s.code));
  if (!queue.length) {
    run = { ...run, code: null };
    renderUnsave();
    renderCounts();
    return;
  }
  run.code = queue[0].code;
  openInRunTab(queue[0]);
  renderUnsave();
  renderCounts();
}

function renderUnsave() {
  renderRun();
  const done = byStatus("done");
  const ul = $("#unsave");
  ul.replaceChildren();
  const gone = done.filter((s) => s.unsaved).length;
  $("#unsave-bar").style.width = done.length ? `${(gone / done.length) * 100}%` : "0";
  if (!done.length) {
    ul.append(el("li", "", "Nothing to unsave yet. Mark reels as Done in Triage."));
    return;
  }
  // Group so whole batches can be cleared with Instagram's own Select tool:
  // by collection when the reel is in one, otherwise by creator.
  const groups = new Map();
  for (const s of done) {
    const key = s.collection ? `c:${s.collection}` : `h:${s.handle}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(s);
  }
  const ordered = [...groups.entries()].sort((a, b) => b[1].filter((s) => !s.unsaved).length - a[1].filter((s) => !s.unsaved).length);
  for (const [key, items] of ordered) {
    const isCollection = key.startsWith("c:");
    const name = key.slice(2);
    const left = items.filter((s) => !s.unsaved);
    const li = el("li", "group");
    const head = el("div", "group-head");
    head.append(el("h3", "", isCollection ? `📁 ${name}` : name === UNKNOWN ? "Other saves" : `@${name}`));
    head.append(el("span", "meta", left.length ? `${left.length} to unsave` : "all unsaved ✓"));
    li.append(head);
    if (left.length > 1) {
      li.append(el("p", "group-tip", isCollection
        ? `Fastest way: in Instagram, open Saved → "${name}" → ⋯ → Select, tap these ${left.length}, and remove them. Then tick them all here.`
        : name === UNKNOWN
          ? `In Instagram's Saved, tap ⋯ → Select and pick these ${left.length}. Then tick them all here.`
          : `Fastest way: in Instagram's Saved, tap ⋯ → Select and pick these ${left.length} from @${name}. Then tick them all here.`));
      const all = el("button", "btn ghost small", `Tick all ${left.length} as unsaved`);
      all.type = "button";
      all.addEventListener("click", () => {
        for (const s of left) s.unsaved = true;
        save();
        renderUnsave();
        renderCounts();
      });
      li.append(all);
    }
    const inner = el("ul", "unsave");
    inner.style.marginTop = "0.6rem";
    for (const s of items.sort((a, b) => Number(a.unsaved) - Number(b.unsaved))) {
      const row = el("li", s.unsaved ? "gone" : "");
      const box = el("input");
      box.type = "checkbox";
      box.checked = s.unsaved;
      box.setAttribute("aria-label", `Unsaved the post from @${s.handle}`);
      box.addEventListener("change", () => {
        s.unsaved = box.checked;
        save();
        renderUnsave();
        renderCounts();
      });
      const who = el("span", "who", `@${s.handle}${s.savedAt ? ` · saved ${new Date(s.savedAt).toLocaleDateString(undefined, { month: "short", year: "numeric" })}` : ""}`);
      const open = el("a", "", "Open ↗");
      open.href = s.url;
      open.target = "_blank";
      open.rel = "noreferrer";
      row.append(box, who, open);
      inner.append(row);
    }
    li.append(inner);
    ul.append(li);
  }
}

// ---------------------------------------------------------------------------

load().then((stored) => {
  state = stored;
  if (saves().length) openApp(byStatus("new").length && !saves().some((s) => state.creators[s.handle]?.category) ? "sort" : "triage");
});
