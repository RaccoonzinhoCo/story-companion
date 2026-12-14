// Free checks that need no AI: leftover editing notes, repeated phrases across the book, repeated chapter titles.
// No Obsidian imports, so it is tested in Node.

export interface StrayNote { line: string; full: string; why: string; }

const NOTE_LABEL = /^\s*[[(*_]*\s*(note|notes|todo|to do|fixme|tip|editor'?s? note|author'?s? note|draft note|reminder)\s*[\]):*_]*\s*[:\-–—]/i;
const INSTRUCTION_START = /^\s*[[(*_]*\s*(keep|vary|rewrite|replace|expand|shorten|trim|cut|add|insert|consider|try|make sure|remember to|don'?t forget|change this|fix this|merge|move this)\b/i;
const INSTRUCTION_HINT = /\b(e\.g\.|for example|the first and last|the middle one|this paragraph|this scene|this chapter|this section|the reader|the author|as written|placeholder|tbd|todo)\b/i;

/** Paragraphs that read like a note to the writer instead of the story (a draft instruction left in the text). */
export function strayNotes(text: string): StrayNote[] {
	const out: StrayNote[] = [];
	for (const raw of text.split(/\n\s*\n/)) {
		const para = raw.trim();
		if (!para || para.startsWith("#") || para.startsWith(">") || para.startsWith("---")) continue;
		const first = para.split("\n")[0];
		const quoted = /^["“«‘']/.test(first);            // dialogue is never a note
		if (NOTE_LABEL.test(first)) { out.push({ line: para.slice(0, 160), full: para, why: "starts like a note" }); continue; }
		if (!quoted && para.length < 420 && INSTRUCTION_START.test(first) && INSTRUCTION_HINT.test(para)) { out.push({ line: para.slice(0, 160), full: para, why: "reads like an instruction" }); continue; }
		if (/^\[[^[\]]{12,}\]$/.test(para) && !para.startsWith("[[")) { out.push({ line: para.slice(0, 160), full: para, why: "text in square brackets" }); continue; }
		if (/<!--|-->/.test(para) || /^\s*\/\/ /.test(first)) out.push({ line: para.slice(0, 160), full: para, why: "a comment left in the text" });
	}
	return out;
}

/** AI output with the stray notes removed; `removed` says how many paragraphs went. */
export function scrubNotes(text: string): { text: string; removed: number } {
	const bad = new Set(strayNotes(text).map((n) => n.line));
	if (!bad.size) return { text, removed: 0 };
	let removed = 0;
	const kept = text.split(/(\n\s*\n)/).filter((chunk, i) => {
		if (i % 2 === 1) return true;
		if (bad.has(chunk.trim().slice(0, 160))) { removed++; return false; }
		return true;
	});
	return { text: kept.join("").replace(/\n{3,}/g, "\n\n").trim(), removed };
}

export interface ChapterText { name: string; title: string; text: string; path?: string; }
export interface Repeat { phrase: string; count: number; chapters: number; where: string[]; }
export interface BookChecks { repeats: Repeat[]; openers: Repeat[]; duplicateTitles: { title: string; names: string[] }[]; notes: { chapter: string; path: string; line: string; full: string; why: string }[]; words: number; }

const STOP = new Set("a an the and or but of to in on at for with as by from into over under i me my you your he him his she her it its we us our they them their was were is are be been am do did does had has have not no so if then than that this these those there here when while what which who whom up out off again very just".split(" "));

function words(text: string): string[] {
	return text.toLowerCase().replace(/[“”"’‘]/g, "'").replace(/[^a-z0-9'à-ÿ\s]+/g, " ").replace(/(^|\s)'+|'+(?=\s|$)/g, " ").split(/\s+/).filter(Boolean);
}

function sentences(text: string): string[] {
	return text.replace(/\s+/g, " ").replace(/([.!?…])\s+/g, "$1\n").split("\n").map((s) => s.trim()).filter((s) => s.length > 0);
}

/** Phrases (4 to 6 words) and sentence openers (2 words) a book leans on too often. */
export function checkBook(chapters: ChapterText[]): BookChecks {
	const total = chapters.reduce((n, c) => n + words(c.text).length, 0);
	const phraseMin = Math.max(8, Math.round(total / 14000));
	const grams = new Map<string, { count: number; chs: Set<number> }>();
	chapters.forEach((c, ci) => {
		const w = words(c.text);
		for (const n of [6, 5, 4]) {
			for (let i = 0; i + n <= w.length; i++) {
				const g = w.slice(i, i + n);
				if (g.every((x) => STOP.has(x))) continue;                          // "and i was in the"
				if (g.filter((x) => !STOP.has(x)).length < 2 && n === 4) continue;  // too little content
				const k = g.join(" ");
				const e = grams.get(k) ?? { count: 0, chs: new Set<number>() };
				e.count++; e.chs.add(ci); grams.set(k, e);
			}
		}
	});
	let hits = [...grams.entries()].filter(([, e]) => e.count >= phraseMin && e.chs.size >= 4)
		.map(([phrase, e]) => ({ phrase, count: e.count, chapters: e.chs.size, where: [...e.chs].slice(0, 6).map((i) => chapters[i].name) }));
	// keep the longest phrase of a family: drop one contained in a longer hit with about the same count
	hits.sort((a, b) => b.phrase.length - a.phrase.length);
	const kept: Repeat[] = [];
	for (const h of hits) if (!kept.some((k) => k.phrase.includes(h.phrase) && k.count >= h.count * 0.7)) kept.push(h);
	hits = kept.sort((a, b) => b.count - a.count).slice(0, 25);

	// sentence openers: the first two words ("I remembered", "She was")
	const op = new Map<string, { count: number; chs: Set<number> }>();
	chapters.forEach((c, ci) => {
		for (const s of sentences(c.text)) {
			const w = words(s);
			if (w.length < 5) continue;
			const k = w.slice(0, 2).join(" ");
			const e = op.get(k) ?? { count: 0, chs: new Set<number>() };
			e.count++; e.chs.add(ci); op.set(k, e);
		}
	});
	const openerMin = Math.max(25, Math.round(total / 3500));
	const openers = [...op.entries()].filter(([k, e]) => e.count >= openerMin && e.chs.size >= 5 && !(STOP.has(k.split(" ")[0]) && STOP.has(k.split(" ")[1] ?? "")) && !/^(i|he|she|it|they|we|the) (was|had|did|said|could|would|felt|looked|didn't|wasn't)$/.test(k))
		.map(([phrase, e]) => ({ phrase, count: e.count, chapters: e.chs.size, where: [] as string[] })).sort((a, b) => b.count - a.count).slice(0, 12);

	const byTitle = new Map<string, string[]>();
	for (const c of chapters) { const t = c.title.trim().toLowerCase(); if (t) byTitle.set(t, [...(byTitle.get(t) ?? []), c.name]); }
	const duplicateTitles = [...byTitle.entries()].filter(([, v]) => v.length > 1).map(([t, names]) => ({ title: chapters.find((c) => c.title.trim().toLowerCase() === t)?.title ?? t, names }));

	const notes = chapters.flatMap((c) => strayNotes(c.text).map((n) => ({ chapter: c.name, path: c.path ?? "", ...n })));
	return { repeats: hits, openers, duplicateTitles, notes, words: total };
}

/** The most overused phrases as a short list for the writing prompts ("don't use these again"). */
export function overused(checks: BookChecks, max = 10): string[] {
	return [...checks.repeats.slice(0, max)].map((r) => r.phrase);
}
