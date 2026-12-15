// What the AI found in each imported chapter, merged into one digest for building the story bible. No Obsidian imports, tested in Node.

// (small local helpers: the tests run this file in Node, which can't resolve extension-less imports)
const obj = (v: unknown): Record<string, unknown> => v && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : {};
const arr = (v: unknown): unknown[] => Array.isArray(v) ? v : [];
const str = (v: unknown): string => typeof v === "string" ? v : typeof v === "number" ? String(v) : "";
const strs = (v: unknown): string[] => arr(v).map(str).filter(Boolean);
const objs = (v: unknown): Record<string, unknown>[] => arr(v).filter((x) => x && typeof x === "object" && !Array.isArray(x)) as Record<string, unknown>[];
const cut = (s: string, max: number) => s.length <= max ? s : s.slice(0, max) + "\n[... cut for length ...]";

export interface ChapterAnalysis {
	summary: string; events: string[]; pov: string;
	characters: { name: string; facts: string[] }[];
	places: { name: string; fact: string }[];
	world: string[];
	timeline: { when: string; event: string }[];
}

export function parseAnalysis(v: unknown): ChapterAnalysis {
	const o = obj(v);
	return {
		summary: str(o.summary).trim(),
		events: strs(o.events).map((x) => x.trim()).filter(Boolean),
		pov: str(o.pov).trim(),
		characters: objs(o.characters).map((c) => ({ name: str(c.name).trim(), facts: strs(c.facts).map((x) => x.trim()).filter(Boolean) })).filter((c) => c.name),
		places: objs(o.places).map((p) => ({ name: str(p.name).trim(), fact: str(p.fact).trim() })).filter((p) => p.name),
		world: strs(o.world).map((x) => x.trim()).filter(Boolean),
		timeline: objs(o.timeline).map((t) => ({ when: str(t.when).trim(), event: str(t.event).trim() })).filter((t) => t.event),
	};
}

const key = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();

/** Everything the chapters established, ready to send in one request: summaries in order, then the most mentioned people and places with their facts. */
export function digest(chapters: { title: string; summary: string; a: ChapterAnalysis | null }[], limit = 90000): string {
	const sums = chapters.map((c, i) => `${i + 1}. ${c.title}: ${c.summary || c.a?.summary || "(no summary)"}`).join("\n");
	const chars = new Map<string, { name: string; n: number; facts: string[] }>();
	const places = new Map<string, { name: string; n: number; facts: string[] }>();
	const world: string[] = [], timeline: string[] = [];
	const add = (m: typeof chars, name: string, facts: string[]) => {
		const e = m.get(key(name)) ?? { name, n: 0, facts: [] };
		e.n++;
		for (const f of facts) if (f && !e.facts.some((x) => key(x) === key(f))) e.facts.push(f);
		m.set(key(name), e);
	};
	chapters.forEach((c, i) => {
		const a = c.a;
		if (!a) return;
		for (const x of a.characters) add(chars, x.name, x.facts.map((f) => `${f} (ch. ${i + 1})`));
		for (const p of a.places) add(places, p.name, p.fact ? [`${p.fact} (ch. ${i + 1})`] : []);
		for (const w of a.world) if (!world.some((x) => key(x) === key(w))) world.push(w);
		for (const t of a.timeline) timeline.push(`${t.when ? t.when + ": " : ""}${t.event} (ch. ${i + 1})`);
	});
	const top = (m: typeof chars, n: number, facts: number) => [...m.values()].sort((x, y) => y.n - x.n).slice(0, n)
		.map((e) => `- ${e.name} (in ${e.n} chapter${e.n === 1 ? "" : "s"}): ${e.facts.slice(0, facts).join("; ")}`).join("\n");
	return [
		`CHAPTER SUMMARIES, IN ORDER:\n${cut(sums, Math.floor(limit * 0.6))}`,
		chars.size && `CHARACTERS MENTIONED, MOST FREQUENT FIRST (with facts from the chapters):\n${cut(top(chars, 60, 8), Math.floor(limit * 0.2))}`,
		places.size && `PLACES MENTIONED:\n${cut(top(places, 40, 3), Math.floor(limit * 0.07))}`,
		world.length && `WORLD FACTS:\n${cut(world.slice(0, 60).map((w) => `- ${w}`).join("\n"), Math.floor(limit * 0.06))}`,
		timeline.length && `TIMELINE NOTES:\n${cut(timeline.slice(0, 80).map((t) => `- ${t}`).join("\n"), Math.floor(limit * 0.07))}`,
	].filter(Boolean).join("\n\n");
}

/** The few facts of one chapter worth filing under the bible notes that now exist (people and places that have a note, plus world and timeline). */
export function chapterFacts(a: ChapterAnalysis, characters: Set<string>, places: Set<string>, max = 6): { subject: string; kind: string; fact: string }[] {
	const out: { subject: string; kind: string; fact: string }[] = [];
	for (const c of a.characters) if (characters.has(key(c.name))) for (const f of c.facts.slice(0, 2)) out.push({ subject: c.name, kind: "character", fact: f });
	for (const p of a.places) if (p.fact && places.has(key(p.name))) out.push({ subject: p.name, kind: "place", fact: p.fact });
	const extra = [...a.world.slice(0, 1).map((w) => ({ subject: "World", kind: "world", fact: w })), ...a.timeline.slice(0, 1).map((t) => ({ subject: "Timeline", kind: "timeline", fact: `${t.when ? t.when + ": " : ""}${t.event}` }))];
	return [...out.slice(0, max - extra.length), ...extra].slice(0, max);
}
