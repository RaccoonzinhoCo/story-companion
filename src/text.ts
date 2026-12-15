// Pure text helpers (no Obsidian imports), so they can be unit-tested with plain Node.

export interface Block { from: number; to: number; text: string; }

/** Parse a model reply as JSON, tolerating code fences and text around the object. */
export function parseJsonLoose(reply: string): unknown {
	let t = reply.trim();
	const fence = t.match(/```(?:json)?\s*([\s\S]*?)```/i);
	if (fence) t = fence[1].trim();
	try { return JSON.parse(t) as unknown; } catch { /* fall through */ }
	const s = t.indexOf("{"), e = t.lastIndexOf("}");
	if (s >= 0 && e > s) {
		try { return JSON.parse(t.slice(s, e + 1)) as unknown; } catch { /* fall through */ }
	}
	throw new Error("The AI's reply wasn't in the expected format. Please try again.");
}

// ---------- reading untyped JSON (AI replies, note properties) safely ----------

/** A JSON object, or an empty one for anything else. */
export function obj(v: unknown): Record<string, unknown> {
	return v !== null && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
}

/** A JSON array, or an empty one for anything else. */
export function arr(v: unknown): unknown[] {
	return Array.isArray(v) ? (v as unknown[]) : [];
}

/** Text from a string, number or boolean; `def` for anything else. */
export function str(v: unknown, def = ""): string {
	if (typeof v === "string") return v;
	if (typeof v === "number" || typeof v === "boolean") return String(v);
	return def;
}

/** A list of texts (non-text items become ""). */
export function strs(v: unknown): string[] {
	return arr(v).map((x) => str(x));
}

/** The objects of a JSON array. */
export function objs(v: unknown): Record<string, unknown>[] {
	return arr(v).filter((x) => x !== null && typeof x === "object" && !Array.isArray(x)).map(obj);
}

const CHAR_MAP: Record<string, string> = {
	"‘": "'", "’": "'", "‚": "'", "‛": "'", "′": "'",
	"“": '"', "”": '"', "„": '"', "‟": '"', "″": '"',
	"«": '"', "»": '"', "…": "...", " ": " ",
};

/** Normalize quotes, ellipses and whitespace, keeping a map from each normalized char to its source index. */
function normalizeWithMap(s: string, lower: boolean): { text: string; map: number[] } {
	let text = "";
	const map: number[] = [];
	let lastSpace = false;
	for (let i = 0; i < s.length; i++) {
		let c = CHAR_MAP[s[i]] ?? s[i];
		if (/\s/.test(c)) {
			if (lastSpace) continue;
			c = " ";
			lastSpace = true;
		} else lastSpace = false;
		if (lower) c = c.toLowerCase();
		for (const ch of c) { text += ch; map.push(i); }
	}
	return { text, map };
}

function nearest(positions: number[], hint: number): number {
	let best = positions[0];
	for (const p of positions) if (Math.abs(p - hint) < Math.abs(best - hint)) best = p;
	return best;
}

function allIndexes(hay: string, needle: string): number[] {
	const out: number[] = [];
	if (!needle) return out;
	let i = hay.indexOf(needle);
	while (i !== -1) { out.push(i); i = hay.indexOf(needle, i + 1); }
	return out;
}

/**
 * Find `quote` in `text` and return its [from, to] range. Tries an exact match first, then one that
 * ignores curly-vs-straight quotes and whitespace differences, then a case-insensitive one.
 * With several matches, picks the one nearest `hint`.
 */
export function findQuote(text: string, quote: string, hint = 0): [number, number] | null {
	if (!quote || !quote.trim()) return null;
	const exact = allIndexes(text, quote);
	if (exact.length) { const f = nearest(exact, hint); return [f, f + quote.length]; }
	for (const lower of [false, true]) {
		const nt = normalizeWithMap(text, lower);
		const nq = normalizeWithMap(quote.trim(), lower).text;
		const hits = allIndexes(nt.text, nq);
		if (!hits.length) continue;
		// map the hint into normalized space
		let nh = 0;
		while (nh < nt.map.length && nt.map[nh] < hint) nh++;
		const s = nearest(hits, nh);
		const from = nt.map[s];
		const to = nt.map[s + nq.length - 1] + 1;
		return [from, to];
	}
	return null;
}

/**
 * Split a note into prose paragraphs, skipping frontmatter, headings, callouts/quotes, code blocks,
 * tables, comments and embeds. Positions are offsets into `doc`.
 */
export function proseBlocks(doc: string): Block[] {
	const blocks: Block[] = [];
	const lines = doc.split("\n");
	let pos = 0;
	let i = 0;
	let inFence = false, inComment = false;
	let cur: Block | null = null;
	const flush = () => { if (cur && cur.text.trim()) blocks.push(cur); cur = null; };

	// frontmatter
	if (lines[0] === "---") {
		let j = 1;
		while (j < lines.length && lines[j] !== "---") j++;
		if (j < lines.length) {
			for (let k = 0; k <= j; k++) pos += lines[k].length + 1;
			i = j + 1;
		}
	}
	for (; i < lines.length; i++) {
		const line = lines[i];
		const start = pos;
		pos += line.length + 1;
		const t = line.trim();
		if (inFence) { if (/^(```|~~~)/.test(t)) inFence = false; continue; }
		if (/^(```|~~~)/.test(t)) { flush(); inFence = true; continue; }
		if (inComment) { if (t.includes("%%")) inComment = false; continue; }
		if (t.startsWith("%%")) { flush(); if (!(t.length > 2 && t.endsWith("%%"))) inComment = true; continue; }
		if (!t || t.startsWith("#") || t.startsWith(">") || t.startsWith("|") || t.startsWith("![[") ||
			/^(-{3,}|\*{3,}|_{3,})$/.test(t)) { flush(); continue; }
		if (!cur) cur = { from: start, to: start + line.length, text: line };
		else { cur.text += "\n" + line; cur.to = start + line.length; }
	}
	flush();
	return blocks;
}

/** The note's prose only, without frontmatter, plan callouts, comments or code. */
export function proseOnly(doc: string): string {
	return proseBlocks(doc).map((b) => b.text).join("\n\n");
}

/** Text of a "> [!plan]" callout (the chapter plan written when the story was planned). */
export function planCallout(doc: string): string {
	const lines = doc.split("\n");
	const out: string[] = [];
	let inside = false;
	for (const l of lines) {
		if (/^>\s*\[!plan\]/i.test(l)) { inside = true; continue; }
		if (inside) {
			if (!l.startsWith(">")) break;
			out.push(l.replace(/^>\s?/, ""));
		}
	}
	return out.join("\n").trim();
}

/** Small stable string hash (FNV-1a), for caching paragraph results. */
export function hash(s: string): string {
	let h = 0x811c9dc5;
	for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
	return (h >>> 0).toString(36) + ":" + s.length;
}

/** Make a string safe as a file name on Windows, Mac, Linux, Android and iOS. */
export function safeFileName(name: string): string {
	const s = name.replace(/[\\/:*?"<>|#^[\]]/g, " ").replace(/\s+/g, " ").trim().replace(/[. ]+$/, "");
	return s.slice(0, 80) || "Untitled";
}

export function cut(s: string, max: number): string {
	return s.length <= max ? s : s.slice(0, max) + "\n[... cut for length ...]";
}

export interface RawIssue { type?: string; quote?: string; suggestion?: string; reason?: string; }
export interface PlacedIssue { from: number; to: number; type: string; quote: string; suggestion: string; reason: string; }

const TYPES = ["grammar", "spelling", "punctuation", "dialogue", "style"];

/** Place the model's issues inside one paragraph: find each quote, drop no-ops, duplicates and overlaps. */
export function placeIssues(paragraph: string, raw: RawIssue[]): PlacedIssue[] {
	const out: PlacedIssue[] = [];
	let hint = 0;
	for (const r of raw ?? []) {
		if (!r || typeof r.quote !== "string" || typeof r.suggestion !== "string") continue;
		const range = findQuote(paragraph, r.quote, hint);
		if (!range) continue;
		const original = paragraph.slice(range[0], range[1]);
		if (original.trim() === r.suggestion.trim()) continue;
		if (out.some((o) => range[0] < o.to && range[1] > o.from)) continue;
		const type = TYPES.includes(String(r.type)) ? String(r.type) : "style";
		out.push({ from: range[0], to: range[1], type, quote: original, suggestion: r.suggestion, reason: String(r.reason ?? "") });
		hint = range[1];
	}
	return out.sort((a, b) => a.from - b.from);
}

const STOP = new Set(["that", "this", "with", "from", "have", "has", "had", "the", "and", "but", "chapter", "bible", "says", "said", "describes", "described", "about", "their", "they", "there", "when", "which", "while", "into", "only", "than", "then"]);
const words = (s: string) => new Set((s.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).filter((w) => w.length > 3 && !STOP.has(w)));

/** Drop "facts" that repeat a listed conflict (contradictions must never be offered as new canon). */
export function dropConflicting<T extends { fact: string }>(facts: T[], conflicts: string[]): T[] {
	const cw = conflicts.map(words);
	return facts.filter((f) => {
		if (/\b(contrary to|contradict|instead of|not as (previously )?described|unlike the bible)\b/i.test(f.fact)) return false;
		const fw = words(f.fact);
		return !cw.some((c) => [...fw].filter((w) => c.has(w)).length >= 3);
	});
}

/** The prose of a drafted chapter from the AI's JSON reply. Models sometimes use another key, or return the paragraphs as a list. */
export function chapterFromReply(res: Record<string, unknown>): string {
	const flat = (v: unknown): string => {
		if (typeof v === "string") return v;
		if (Array.isArray(v)) return v.map((x) => flat(x).trim()).filter(Boolean).join("\n\n");
		if (v && typeof v === "object") { const o = v as Record<string, unknown>; return flat(o.text ?? o.content ?? o.paragraphs ?? o.prose ?? o.body ?? ""); }
		return "";
	};
	for (const k of ["chapter", "text", "content", "prose", "story", "draft", "body"]) {
		const t = flat(res[k]).trim();
		if (t.length >= 200) return t;
	}
	return "";
}
