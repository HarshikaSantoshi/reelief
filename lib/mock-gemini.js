/** A stand-in for Gemini, used only for local testing (REELIEF_MOCK_AI=1). */
const GUESS = [
  [/eat|cook|bak|kitchen|recipe|food|chef|meal/i, "Recipes"],
  [/fit|gym|yoga|run|lift|pilates/i, "Workouts"],
  [/sf|travel|spots|guide|eats.?sf|cafe|city/i, "Places"],
  [/style|outfit|fashion|makeup|decor|home/i, "Style"],
  [/learn|code|tech|tips|money|career|ai/i, "Learn"],
  [/meme|lol|funny|cat|dog|comedy/i, "Funny"],
];

export async function mockGemini(system, parts) {
  if (system.includes("saved reels from")) {
    const creators = JSON.parse(parts[0].text);
    return {
      creators: creators.map((c) => {
        const hit = GUESS.find(([re]) => re.test(c.handle));
        return { handle: c.handle, category: hit ? hit[1] : "Other", confidence: hit ? 0.8 : 0.2 };
      }),
    };
  }
  const text = parts.map((p) => p.text ?? "").join("\n");
  if (/place|cafe|restaurant/i.test(text)) return { kind: "place", name: "Corgi Cafe", area: "SoMa, San Francisco", type: "cafe", why: "Matcha and actual corgis on weekends." };
  if (/workout|squat|reps/i.test(text)) return { kind: "workout", title: "10-minute core", moves: [{ name: "Dead bug", detail: "3 x 12" }, { name: "Plank", detail: "3 x 45 s" }], notes: "" };
  return {
    kind: "recipe",
    title: "15-minute chili garlic noodles",
    time: "15 min",
    servings: "2",
    ingredients: ["200 g noodles", "3 cloves garlic", "2 tbsp chili crisp", "1 tbsp soy sauce", "Scallions"],
    steps: ["Boil the noodles.", "Fry the garlic in oil until golden.", "Toss everything with chili crisp and soy sauce.", "Top with scallions."],
  };
}
