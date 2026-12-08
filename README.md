# Reelief

**Clean up your Instagram saved reels.**

You saved hundreds of reels "for later." Later never came. Reelief helps you go through them: sort by creator in a few taps, swipe through the rest, turn the keepers into recipe cards, places to go and workouts, and unsave everything else.

**Try it:** <your-vercel-url>

DELETE THIS LINE AND ADD A DEMO GIF

## Why

<!-- Write this in your own words. Starter: -->
My saved folder had turned into a junk drawer: recipes I never cooked, cafés I never went to, workouts I never did. Instagram's Saved tab is one endless grid with no search, so the stuff I actually wanted was buried under the stuff I didn't.

## How it works

1. **Import your export.** Instagram's "Download your information" includes a list of everything you saved: the creator, the link, and when. Reelief reads it in your browser.
2. **Sort by creator first.** You probably saved 100+ reels from a few dozen accounts. Gemini suggests a category for each account from its handle, and one tap sorts all of that creator's reels.
3. **Swipe through the rest.** Each reel plays through Instagram's official embed. Keep it (into Recipes, Places, Workouts…), mark it done, or push it to later. Arrow keys and undo work too.
4. **See your keepers by category or by creator.** Grouped by creator, each set comes with a quick guide to turning it into a real collection in Instagram.
5. **Turn keepers into something useful.** Paste the caption, add a screenshot, or paste what Meta's Muse says about the reel (Reelief copies a ready-made prompt for it, since Muse can watch the video itself), and Gemini turns it into a recipe card (ingredients and steps), a place (with a Maps link), a workout, or a few key points.
6. **Unsave the rest, in batches.** Instagram doesn't let other apps unsave for you, so Reelief groups everything you're done with by collection and creator, and tells you how to clear each batch with Instagram's own Select tool. You can also clear a whole collection, or everything from one creator, in one tap. On a laptop, an unsave run opens each reel in turn: tap the bookmark, close the tab, press Enter for the next. Reelief never clicks anything on Instagram for you.

## Privacy

- Your saves, lists and progress stay in your browser (IndexedDB, which handles exports of 20,000+ saves). There's no account and no database.
- Only creator handles (for sorting) and the captions or screenshots you choose to add are sent to Gemini.
- Reelief never logs in to Instagram.

## Results

<!-- Fill in from your own cleanup: -->
- My saves: __ reels from __ creators. Sorted in __ minutes; kept __, unsaved __.

## Run it yourself

```bash
cp .env.example .env.local   # add your Gemini key
npm run dev                   # http://localhost:3000
```

No key? `REELIEF_MOCK_AI=1 npm run dev` uses a stand-in for Gemini.

| Variable | What it's for |
|---|---|
| `GEMINI_API_KEY` | Sorting creators and turning captions and screenshots into cards |
| `GEMINI_MODEL` | Optional, defaults to `gemini-3.5-flash` |
| `KV_REST_API_URL`, `KV_REST_API_TOKEN` | Optional: Upstash Redis for rate limits across instances |
| `AI_CALLS_PER_DAY` | Optional daily cap on AI calls (default 500) |

## What I'd change

- Read the Instagram export zip directly, without unzipping.
- A map view for all your saved places.
- Sync lists between phone and laptop.

## License

MIT
