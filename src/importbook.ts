// Turns an existing manuscript (PDF, EPUB, DOCX, Markdown, plain text) into chapters. Pure functions (no Obsidian), unit-tested.
// Every source becomes a list of tokens (paragraphs, scene breaks, headings); splitChapters() then finds the chapters.

import { strFromU8, unzipSync } from "fflate";

export interface Tok {
	text: string;
	h?: number;       // explicit heading level (1 = top) from a format that knows (EPUB, DOCX, Markdown)
	big?: boolean;    // set in a PDF when the line is set larger than the body text
	br?: boolean;     // a scene break
}
export interface ImportChapter { title: string; paragraphs: string[]; words: number; skip: boolean; note: string; }
export interface ImportedBook {
	title: string; author: string; language: string;
	chapters: ImportChapter[];
	warnings: string[];
	source: string;
}

export const SCENE_BREAK = "* * *";

const wordsOf = (s: string) => s.split(/\s+/).filter(Boolean).length;

/** Plain-text clean-up shared by every source: ligatures, soft hyphens, odd spaces. */
export function cleanText(s: string): string {
	return s
		.replace(/\u00ad|\u200b|\u200c|\u200d|\ufeff/g, "")
		.replace(/ﬀ/g, "ff").replace(/ﬁ/g, "fi").replace(/ﬂ/g, "fl").replace(/ﬃ/g, "ffi").replace(/ﬄ/g, "ffl").replace(/ﬅ|ﬆ/g, "st")
		.replace(/[\u00a0\u2002-\u200a\u202f]/g, " ")
		.replace(/[\u00a0\u2002-\u200a\u202f]/g, " ")
		.trim();
}

const SCENE_RE = /^[\s*#•·~_=\-–—.○◆♦❖◇§†‡+]{1,16}$/;
export const isSceneBreak = (s: string) => SCENE_RE.test(s) && /[^\s]/.test(s) && s.replace(/\s/g, "").length >= (/^[-–—.]+$/.test(s.trim()) ? 3 : 1) && !/^[-–—]$/.test(s.trim());

// ---------------------------------------------------------------- PDF

export interface PdfItem { str: string; x: number; y: number; w: number; h: number; }
export interface PdfPage { items: PdfItem[]; }
interface Line { text: string; x: number; xEnd: number; y: number; h: number; page: number; }

const median = (a: number[]) => { if (!a.length) return 0; const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };
const modeOf = (a: number[], step: number) => {
	const m = new Map<number, number>();
	for (const v of a) { const k = Math.round(v / step) * step; m.set(k, (m.get(k) ?? 0) + 1); }
	let best = 0, bc = -1;
	for (const [k, c] of m) if (c > bc) { best = k; bc = c; }
	return best;
};

function pageLines(p: PdfPage, page: number): Line[] {
	const items = p.items.filter((i) => i.str.length > 0 && Number.isFinite(i.x) && Number.isFinite(i.y));
	items.sort((a, b) => b.y - a.y);
	const rows: { y: number; h: number; items: PdfItem[] }[] = [];
	for (const it of items) {
		const row = rows[rows.length - 1];
		const h = it.h || 10;
		if (row && Math.abs(it.y - row.y) <= 0.5 * Math.max(h, row.h)) { row.items.push(it); if (it.str.trim()) row.h = Math.max(row.h, h); }
		else rows.push({ y: it.y, h: it.str.trim() ? h : 0, items: [it] });
	}
	const out: Line[] = [];
	for (const r of rows) {
		r.items.sort((a, b) => a.x - b.x);
		let text = "", end = NaN;
		for (const it of r.items) {
			const gap = it.x - end;
			if (!Number.isNaN(end) && gap > 0.15 * (r.h || 10) && !/\s$/.test(text) && !/^\s/.test(it.str)) text += " ";
			text += it.str;
			end = Math.max(Number.isNaN(end) ? -Infinity : end, it.x + it.w);
		}
		const t = cleanText(text);
		if (!t) continue;
		out.push({ text: t, x: r.items[0].x, xEnd: end, y: r.y, h: r.h || 10, page });
	}
	return out;
}

const TERMINAL = /[.!?…:;"”’»)\]]$/;

/** Text lines of a PDF -> paragraphs: running headers, footers and page numbers removed, hyphenated words joined, headings flagged. */
export function pdfTokens(pages: PdfPage[]): Tok[] {
	const perPage = pages.map((p, i) => pageLines(p, i));
	const all = perPage.flat();
	if (!all.length) return [];
	// body text size = the most common size, weighted by how much text has it
	const bodyH = modeOf(all.flatMap((l) => Array(Math.max(1, Math.round(l.text.length / 10))).fill(l.h) as number[]), 0.5) || 10;

	// running headers and footers: the first and last two lines of a page that come back on many pages
	const keyOf = (t: string) => t.toLowerCase().replace(/\d+/g, "#").replace(/\s+/g, " ").trim();
	const counts = new Map<string, number>();
	const edge = (ls: Line[]) => [...ls.slice(0, 2), ...ls.slice(-2)].filter((l, i, a) => a.indexOf(l) === i);
	for (const ls of perPage) for (const l of edge(ls)) if (l.h <= bodyH * 1.1) counts.set(keyOf(l.text), (counts.get(keyOf(l.text)) ?? 0) + 1);
	const need = Math.max(3, Math.round(pages.length * 0.25));
	const dead = new Set<Line>();
	for (const ls of perPage) for (const l of edge(ls)) if (l.h <= bodyH * 1.1 && (counts.get(keyOf(l.text)) ?? 0) >= need) dead.add(l);
	// a page number that is the first or last line, even when the numbering is too irregular to repeat
	for (const ls of perPage) for (const l of [ls[0], ls[ls.length - 1]]) if (l && /^[-–—\s]*(\d{1,4}|[ivxlc]{1,6})[-–—\s]*$/i.test(l.text) && l.h <= bodyH * 1.05 && ls.length > 3) dead.add(l);

	// page geometry
	const geo = perPage.map((ls) => {
		const body = ls.filter((l) => !dead.has(l) && l.h <= bodyH * 1.15 && l.text.length > 25);
		const left = body.length ? modeOf(body.map((l) => l.x), 3) : (ls[0]?.x ?? 0);
		const right = body.length ? Math.max(...body.map((l) => l.xEnd)) : (ls[0]?.xEnd ?? 0);
		return { left, right };
	});
	const gaps: number[] = [];
	for (const ls of perPage) {
		const k = ls.filter((l) => !dead.has(l));
		for (let i = 1; i < k.length; i++) { const g = k[i - 1].y - k[i].y; if (g > bodyH * 0.8 && g < bodyH * 2.2) gaps.push(g); }
	}
	const lineGap = median(gaps) || bodyH * 1.3;

	const lines = all.filter((l) => !dead.has(l));
	const paras: { text: string; big: boolean }[] = [];
	let cur: Line[] = [];
	const flush = () => {
		if (!cur.length) return;
		let text = "";
		for (const l of cur) {
			if (!text) { text = l.text; continue; }
			if (/[\p{L}]-$/u.test(text) && /^\p{Ll}/u.test(l.text)) text = text.slice(0, -1) + l.text;   // "mid-" + "night" -> "midnight"
			else text += " " + l.text;
		}
		paras.push({ text: cleanText(text), big: cur.every((l) => l.h > bodyH * 1.2) });
		cur = [];
	};
	for (let i = 0; i < lines.length; i++) {
		const l = lines[i], prev = cur[cur.length - 1];
		if (prev) {
			const g = geo[l.page], pg = geo[prev.page];
			const width = Math.max(1, pg.right - pg.left);
			const samePage = prev.page === l.page;
			const sizeChange = Math.abs(l.h - prev.h) > bodyH * 0.2;
			const bigGap = samePage && prev.y - l.y > lineGap * 1.45;
			const indent = l.x - g.left > bodyH * 0.9 && l.h <= bodyH * 1.15;
			const shortPrev = prev.xEnd < pg.left + width * 0.8 && TERMINAL.test(prev.text) && prev.h <= bodyH * 1.15;
			if (sizeChange || bigGap || indent || shortPrev) flush();
		}
		cur.push(l);
	}
	flush();

	return paras.filter((p) => p.text).map((p): Tok => {
		if (isSceneBreak(p.text)) return { text: SCENE_BREAK, br: true };
		return p.big && p.text.length <= 120 ? { text: p.text, big: true } : { text: p.text };
	});
}

// ---------------------------------------------------------------- finding the chapters

const NUM = "(?:\\d{1,4}|[ivxlcdm]{1,8}|[\\p{L}-]{2,20})";
const CHAPTER_RE = new RegExp(`^(?:chapter|chap\\.|cap[ií]tulo|cap\\.|chapitre|kapitel|capitolo|hoofdstuk|rozdzia[łl]|глава)\\s+(${NUM})\\b[\\s.:–—-]*(.{0,80})$`, "iu");
const SPECIAL_RE = /^(prologue|epilogue|interlude|pr[óo]logo|ep[íi]logo|prolog|epilog|pr[ée]lude|[ée]pilogue)\b[\s.:–—-]*(.{0,60})$/i;
const PART_RE = new RegExp(`^(?:part|parte|partie|teil|book|livro|libro|livre)\\s+${NUM}\\b.{0,60}$`, "iu");
const NUMBER_ONLY = /^(\d{1,3}|[ivxlcdm]{1,7})\.?$/i;
const SKIP_TITLE = /^(copyright|contents|table of contents|toc|dedication|acknowledg|about the author|title page|also by|index|cover|half title|colophon|praise|epigraph|sum[áa]rio|[íi]ndice|agradecimentos|dedicat[óo]ria|table des mati|inhalt|indice)/i;

function romanValue(s: string): number {
	const m: Record<string, number> = { i: 1, v: 5, x: 10, l: 50, c: 100, d: 500, m: 1000 };
	let n = 0;
	const t = s.toLowerCase();
	for (let i = 0; i < t.length; i++) { const v = m[t[i]], nx = m[t[i + 1]] ?? 0; n += v < nx ? -v : v; }
	return n;
}
const numValue = (s: string) => /^\d+$/.test(s) ? Number(s) : romanValue(s);

/** A contents-page line: dot leaders, or a title followed by its page number ("Chapter 3 The Door 41"). */
const isTocLine = (s: string) => /\.{3,}|(?:\.\s){3,}|…{2,}/.test(s) || (/\s\d{1,4}$/.test(s) && wordsOf(s.replace(/^\S+\s+\S+\s*/, "")) >= 3);

type Kind = "chapter" | "special" | "part" | "number" | null;
function kindOf(t: Tok): Kind {
	if (t.br || t.text.length > 100) return null;
	const s = t.text.trim();
	if (PART_RE.test(s) && !/[.!?]\s+\p{L}/u.test(s)) return "part";
	const c = s.match(CHAPTER_RE);
	if (c) {
		const tail = c[2] ?? "";
		if (/[.!?]$/.test(tail) && wordsOf(tail) > 5) return null;      // a sentence that happens to start with "Chapter"
		if (isTocLine(s)) return null;
		return "chapter";
	}
	if (SPECIAL_RE.test(s) && !isTocLine(s) && wordsOf(s) <= 8) return "special";
	if (NUMBER_ONLY.test(s)) return "number";
	return null;
}

/** "THE DOOR" -> "The Door" (roman numerals stay as they are). */
function caps(s: string): string {
	if (!/\p{L}{3}/u.test(s) || s !== s.toUpperCase() || s === s.toLowerCase()) return s;
	return s.toLowerCase().replace(/\p{L}[\p{L}']*/gu, (w) => /^[ivxlcdm]{1,6}$/.test(w) && /^(?:m{0,3})(cm|cd|d?c{0,3})(xc|xl|l?x{0,3})(ix|iv|v?i{0,3})$/.test(w) && w.length > 1 ? w.toUpperCase() : w[0].toUpperCase() + w.slice(1));
}

function headTitle(t: Tok, next: Tok | undefined, kind: Kind | "explicit" | "big"): { title: string; usedNext: boolean } {
	const s = t.text.trim().replace(/\*+/g, "").replace(/^#+\s*/, "");
	const tidy = (x: string) => caps(x.replace(/^[\s.:–—-]+|[\s.]+$/g, "").replace(/\s+/g, " "));
	if (kind === "chapter") {
		const m = s.match(CHAPTER_RE);
		const tail = tidy(m?.[2] ?? "");
		const num = m?.[1] ?? "";
		if (tail) return { title: tail, usedNext: false };
		const sub = subtitle(next);
		return { title: sub || tidy(s) || `Chapter ${num}`, usedNext: !!sub };
	}
	if (kind === "number") {
		const sub = subtitle(next);
		return { title: sub || `Chapter ${tidy(s)}`, usedNext: !!sub };
	}
	if (kind === "special") {
		const m = s.match(SPECIAL_RE);
		const tail = tidy(m?.[2] ?? "");
		return { title: tail ? `${tidy(m?.[1] ?? s)}: ${tail}` : tidy(s), usedNext: false };
	}
	return { title: tidy(s), usedNext: false };
}

/** The line after "Chapter 3" or "3" when it is the chapter's name: short, no full stop, not a heading itself. */
function subtitle(next: Tok | undefined): string {
	if (!next || next.br || next.text.length > 70 || wordsOf(next.text) > 9) return "";
	if (kindOf(next)) return "";
	const s = next.text.trim().replace(/\*+/g, "");
	if (/[.!?…"”,;:]$/.test(s) && !next.big) return "";
	return s.replace(/[\s.]+$/, "");
}

export function splitChapters(tokens: Tok[], title = "", opts: { keepFront?: boolean } = {}): { chapters: ImportChapter[]; method: string; warnings: string[] } {
	const warnings: string[] = [];
	const toks = tokens.filter((t) => t.text.trim() || t.br);
	type Head = { i: number; kind: Kind | "explicit" | "big" };
	let heads: Head[] = [];
	let method = "";

	// 1) headings the file format itself marks
	const lv = new Map<number, number>();
	for (const t of toks) if (t.h && t.h >= 1) lv.set(t.h, (lv.get(t.h) ?? 0) + 1);
	const level = [...lv.keys()].sort((a, b) => a - b).find((k) => (lv.get(k) ?? 0) >= 2);
	if (level !== undefined) {
		heads = toks.flatMap((t, i): Head[] => t.h === level ? [{ i, kind: "explicit" }] : []);
		method = "headings in the file";
	}
	// 2) "Chapter 3", "Prologue"...
	if (!heads.length) {
		const h = toks.flatMap((t, i): Head[] => { const k = kindOf(t); return k === "chapter" || k === "special" ? [{ i, kind: k }] : []; });
		if (h.length >= 2) { heads = h; method = "chapter headings"; }
	}
	// 3) lines set larger than the text
	if (!heads.length) {
		const h = toks.flatMap((t, i): Head[] => t.big && !t.br && t.text.length <= 100 && !/[.!?]$/.test(t.text) && kindOf(t) !== "part" ? [{ i, kind: "big" }] : []);
		if (h.length >= 3 && h.length <= 400) { heads = h; method = "large headings"; }
	}
	// 4) bare numbers counting 1, 2, 3...
	if (!heads.length) {
		const h: Head[] = [];
		let want = 1;
		toks.forEach((t, i) => { if (kindOf(t) === "number" && numValue(t.text.trim().replace(/\.$/, "")) === want) { h.push({ i, kind: "number" }); want++; } });
		if (h.length >= 3) { heads = h; method = "chapter numbers"; }
	}

	const make = (list: Tok[], t: string, note = ""): ImportChapter => {
		const paragraphs = list.map((x) => x.br ? SCENE_BREAK : x.text.trim());
		while (paragraphs.length && paragraphs[paragraphs.length - 1] === SCENE_BREAK) paragraphs.pop();
		const words = paragraphs.reduce((n, p) => n + (p === SCENE_BREAK ? 0 : wordsOf(p)), 0);
		return { title: t, paragraphs, words, skip: false, note };
	};
	const chapters: ImportChapter[] = [];

	if (!heads.length) {
		// no headings at all: cut into parts of about 3000 words at a scene break or paragraph end
		method = "no headings found";
		warnings.push("No chapter headings were found, so the text was cut into parts of about 3000 words. Rename them and move the cuts in the preview.");
		let buf: Tok[] = [], n = 0;
		const emit = () => { if (buf.length) chapters.push(make(buf, `Part ${chapters.length + 1}`)); buf = []; n = 0; };
		for (const t of toks) {
			buf.push(t); n += t.br ? 0 : wordsOf(t.text);
			if (n >= 3000 && (t.br || /[.!?…"”]$/.test(t.text.trim()))) emit();
		}
		emit();
	} else {
		const front = toks.slice(0, heads[0].i).filter((t) => !(kindOf(t) === "part"));
		if (front.length) {
			const c = make(front, title || "Front matter");
			c.note = "Before the first chapter heading";
			if (c.words >= 1500 && opts.keepFront !== false) { c.title = "Opening"; chapters.push(c); } else { c.skip = true; c.title = "Front matter"; if (c.words) chapters.push(c); }
		}
		let parts = 0;
		for (let k = 0; k < heads.length; k++) {
			const hd = heads[k];
			const end = k + 1 < heads.length ? heads[k + 1].i : toks.length;
			let body = toks.slice(hd.i + 1, end);
			const { title: t, usedNext } = headTitle(toks[hd.i], body[0], hd.kind);
			if (usedNext) body = body.slice(1);
			const kept = body.filter((x) => { if (kindOf(x) === "part") { parts++; return false; } return true; });
			chapters.push(make(kept, t));
		}
		if (parts) warnings.push(`${parts} "Part" heading${parts === 1 ? " was" : "s were"} left out (parts aren't chapters). They are easy to add back by hand.`);
	}

	// chapters that are probably not story: contents, copyright, empty headings
	chapters.forEach((c, i) => {
		const last = i === chapters.length - 1;
		if (SKIP_TITLE.test(c.title)) { c.skip = true; c.note = "Looks like front or back matter"; }
		else if (c.words < 25 && !(last && c.words > 0)) { c.skip = true; c.note = c.words === 0 ? "Empty (a heading with no text, maybe the contents page)" : "Very short"; }
	});
	return { chapters, method, warnings };
}

/** Make sure an imported chapter list reads well: no empty titles, unique-ish names stay as they are (the author renames in the preview). */
export function finishBook(b: Omit<ImportedBook, "warnings"> & { warnings?: string[] }): ImportedBook {
	const chapters = b.chapters.map((c, i) => ({ ...c, title: c.title.trim() || `Chapter ${i + 1}` }));
	return { ...b, chapters, warnings: b.warnings ?? [] };
}

// ---------------------------------------------------------------- text, Markdown

export function textTokens(src: string, markdown: boolean): Tok[] {
	const text = src.replace(/\r\n?/g, "\n").replace(/^\ufeff/, "");
	const blocks = /\n\s*\n/.test(text) ? text.split(/\n\s*\n/) : text.split("\n");
	const out: Tok[] = [];
	for (const b of blocks) {
		const raw = b.trim();
		if (!raw) continue;
		if (markdown) {
			const lines = raw.split("\n");
			// headings can sit on the line right before text
			let buf: string[] = [];
			const flushBuf = () => { if (buf.length) { const p = cleanText(buf.join(" ")); if (p) out.push(isSceneBreak(p) || /^(-{3,}|\*{3,}|_{3,})$/.test(p) ? { text: SCENE_BREAK, br: true } : { text: p }); buf = []; } };
			for (const ln of lines) {
				const h = ln.match(/^(#{1,6})\s+(.*\S)\s*$/);
				if (h) { flushBuf(); out.push({ text: cleanText(h[2]), h: h[1].length }); } else buf.push(ln.trim());
			}
			flushBuf();
		} else {
			const p = cleanText(raw.split("\n").map((l) => l.trim()).join(" "));
			if (p) out.push(isSceneBreak(p) ? { text: SCENE_BREAK, br: true } : { text: p });
		}
	}
	return out;
}

// ---------------------------------------------------------------- XML / HTML helpers

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: "\"", apos: "'", nbsp: " ", mdash: "—", ndash: "–", hellip: "…", lsquo: "‘", rsquo: "’", ldquo: "“", rdquo: "”", shy: "", copy: "©", laquo: "«", raquo: "»" };
export function decodeEntities(s: string): string {
	return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
		if (e[0] === "#") { const n = e[1].toLowerCase() === "x" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10); try { return String.fromCodePoint(n); } catch { return ""; } }
		return ENTITIES[e.toLowerCase()] ?? m;
	});
}
const attr = (tag: string, name: string) => decodeEntities(tag.match(new RegExp(`\\b${name}\\s*=\\s*("([^"]*)"|'([^']*)')`, "i"))?.slice(2).find((x) => x !== undefined) ?? "");
const tagText = (xml: string, name: string) => decodeEntities((xml.match(new RegExp(`<${name}\\b[^>]*>([\\s\\S]*?)</${name}>`, "i"))?.[1] ?? "").replace(/<[^>]+>/g, "")).trim();

/** Inline markup -> Markdown (*italic*, **bold**) with other tags removed. */
function inlineMd(html: string): string {
	// open and close markers differ so spaces can be moved outside them: "*word *" -> "*word* "
	let s = html
		.replace(/<(?:em|i|cite)\b[^>]*>/gi, "\ue001").replace(/<\/(?:em|i|cite)>/gi, "\ue003")
		.replace(/<(?:strong|b)\b[^>]*>/gi, "\ue002").replace(/<\/(?:strong|b)>/gi, "\ue004")
		.replace(/<br\s*\/?>/gi, " ")
		.replace(/<[^>]+>/g, "");
	s = decodeEntities(s);
	s = s.replace(/\ue001\s*\ue003/g, "").replace(/\ue002\s*\ue004/g, "");
	s = s.replace(/([\ue001\ue002])(\s+)/g, "$2$1").replace(/(\s+)([\ue003\ue004])/g, "$2$1");
	s = s.replace(/[\ue001\ue003]/g, "*").replace(/[\ue002\ue004]/g, "**");
	return cleanText(s);
}

/** One XHTML chapter file -> tokens. Block elements become paragraphs, h1-h6 explicit headings. */
export function htmlTokens(html: string): Tok[] {
	const body = html.replace(/<head\b[\s\S]*?<\/head>/i, "").replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, "").replace(/<!--[\s\S]*?-->/g, "");
	const out: Tok[] = [];
	// every block tag ends a paragraph; line breaks inside the source's paragraphs are just spaces
	const blocks = body.replace(/\s*\n\s*/g, " ").replace(/<\/?(?:body|html|section|article|aside|nav|ul|ol|table|tbody|tr|td|th|figure|figcaption|header|footer|main|div|blockquote)\b[^>]*>/gi, "\n").replace(/<\/(p|li|h[1-6])>/gi, "</$1>\n").replace(/<hr\b[^>]*\/?>/gi, "\n<hr/>\n");
	for (const part of blocks.split("\n")) {
		const s = part.trim();
		if (!s) continue;
		if (/^<hr\b/i.test(s)) { out.push({ text: SCENE_BREAK, br: true }); continue; }
		const h = s.match(/^<h([1-6])\b[^>]*>([\s\S]*?)<\/h\1>$/i);
		if (h) { const t = inlineMd(h[2]).replace(/\*/g, "").trim(); if (t) out.push({ text: t, h: Number(h[1]) }); continue; }
		const plain = cleanText(decodeEntities(s.replace(/<[^>]+>/g, "")));
		if (!plain) continue;
		if (isSceneBreak(plain)) { out.push({ text: SCENE_BREAK, br: true }); continue; }
		const t = inlineMd(s);
		if (t) out.push({ text: t });
	}
	return out;
}

// ---------------------------------------------------------------- EPUB

const FONT_ENC = ["http://www.idpf.org/2008/embedding", "http://ns.adobe.com/pdf/enc#RC"];

export function parseEpub(data: Uint8Array): ImportedBook {
	let files: Record<string, Uint8Array>;
	try { files = unzipSync(data); } catch { throw new Error("This file isn't a readable EPUB (it could be damaged)."); }
	const read = (p: string) => { const f = files[p] ?? files[decodeURIComponent(p)]; return f ? strFromU8(f) : ""; };
	const enc = read("META-INF/encryption.xml");
	if (enc) {
		const algs = [...enc.matchAll(/Algorithm\s*=\s*"([^"]+)"/gi)].map((m) => m[1]);
		if (algs.some((a) => !FONT_ENC.includes(a)) || (!algs.length && /EncryptedData/i.test(enc)))
			throw new Error("This EPUB is copy-protected (DRM), so its text can't be read. Use a copy without protection, for example your own manuscript exported from your writing app.");
	}
	const container = read("META-INF/container.xml");
	const opfPath = attr(container.match(/<rootfile\b[^>]*>/i)?.[0] ?? "", "full-path");
	if (!opfPath || !read(opfPath)) throw new Error("This EPUB has no readable content list.");
	const opf = read(opfPath);
	const dir = opfPath.includes("/") ? opfPath.slice(0, opfPath.lastIndexOf("/") + 1) : "";
	const manifest = new Map<string, { href: string; type: string; props: string }>();
	for (const m of opf.matchAll(/<item\b[^>]*>/gi)) {
		const id = attr(m[0], "id");
		if (id) manifest.set(id, { href: attr(m[0], "href"), type: attr(m[0], "media-type"), props: attr(m[0], "properties") });
	}
	const spine = [...opf.matchAll(/<itemref\b[^>]*>/gi)].map((m) => ({ id: attr(m[0], "idref"), linear: attr(m[0], "linear") }))
		.filter((s) => s.linear !== "no");
	const title = tagText(opf, "dc:title"), author = tagText(opf, "dc:creator"), language = tagText(opf, "dc:language");

	const docs: { tokens: Tok[]; name: string }[] = [];
	for (const s of spine) {
		const it = manifest.get(s.id);
		if (!it || !/x?html/i.test(it.type) || /\bnav\b/.test(it.props)) continue;
		const path = (dir + it.href.split("#")[0]).replace(/[^/]+\/\.\.\//g, "");
		const html = read(path);
		if (!html) continue;
		const tokens = htmlTokens(html);
		if (tokens.length) docs.push({ tokens, name: it.href });
	}
	if (!docs.length) throw new Error("No text was found in this EPUB.");

	const warnings: string[] = [];
	const headed = docs.filter((d) => d.tokens.some((t) => t.h && t.h <= 3)).length;
	let chapters: ImportChapter[];
	if (docs.length >= 3 && headed >= 2) {
		// one file per chapter (files without a heading continue the chapter before them)
		const raw: { title: string; tokens: Tok[] }[] = [];
		for (const d of docs) {
			const hi = d.tokens.findIndex((t) => t.h && t.h <= 3);
			if (hi < 0 || hi > 3) { if (raw.length) raw[raw.length - 1].tokens.push(...d.tokens); else raw.push({ title: "", tokens: [...d.tokens] }); continue; }
			const head = d.tokens[hi];
			let rest = d.tokens.slice(hi + 1);
			// "Chapter 3" in an h1 with the name in a second heading right below it
			let t = head.text;
			if (rest[0]?.h && rest[0].h <= 4 && wordsOf(rest[0].text) <= 10) { t = kindOf({ text: head.text }) ? rest[0].text : `${head.text}: ${rest[0].text}`; rest = rest.slice(1); }
			rest = rest.map((x) => x.h ? { text: `## ${x.text}` } : x);
			raw.push({ title: t, tokens: rest });
		}
		chapters = raw.map((r) => {
			const paragraphs = r.tokens.map((x) => x.br ? SCENE_BREAK : x.text);
			while (paragraphs.length && paragraphs[paragraphs.length - 1] === SCENE_BREAK) paragraphs.pop();
			return { title: r.title || "Front matter", paragraphs, words: paragraphs.reduce((n, p) => n + (p === SCENE_BREAK || p.startsWith("## ") ? 0 : wordsOf(p)), 0), skip: false, note: "" };
		});
		chapters.forEach((c, i) => {
			if (SKIP_TITLE.test(c.title) || (!c.title || c.title === "Front matter")) { c.skip = true; c.note = "Looks like front or back matter"; }
			else if (c.words < 25 && i < chapters.length - 1) { c.skip = true; c.note = "Very short"; }
		});
	} else {
		const r = splitChapters(docs.flatMap((d) => d.tokens), title);
		chapters = r.chapters; warnings.push(...r.warnings);
	}
	return finishBook({ title, author, language, chapters, warnings, source: "EPUB" });
}

// ---------------------------------------------------------------- DOCX

export function parseDocx(data: Uint8Array): ImportedBook {
	let files: Record<string, Uint8Array>;
	try { files = unzipSync(data); } catch { throw new Error("This file isn't a readable Word document."); }
	const doc = files["word/document.xml"] ? strFromU8(files["word/document.xml"]) : "";
	if (!doc) throw new Error("This Word file has no text (it may be an old .doc file: save it as .docx first).");
	const core = files["docProps/core.xml"] ? strFromU8(files["docProps/core.xml"]) : "";
	const tokens: Tok[] = [];
	for (const pm of doc.matchAll(/<w:p\b[^>]*>([\s\S]*?)<\/w:p>/g)) {
		const p = pm[1];
		const style = attr(p.match(/<w:pStyle\b[^>]*>/)?.[0] ?? "", "w:val");
		let text = "";
		for (const rm of p.matchAll(/<w:r\b[^>]*>([\s\S]*?)<\/w:r>/g)) {
			const r = rm[1];
			const pr = r.match(/<w:rPr>([\s\S]*?)<\/w:rPr>/)?.[1] ?? "";
			const on = (t: string) => new RegExp(`<w:${t}(?:\\s[^>]*)?/?>`).test(pr) && !new RegExp(`<w:${t}\\s[^>]*w:val="(?:0|false|none)"`).test(pr);
			let t = "";
			for (const m of r.matchAll(/<w:t\b[^>]*>([\s\S]*?)<\/w:t>|<w:tab\s*\/>|<w:br\b(?![^>]*w:type="page")[^>]*\/>/g)) t += m[1] !== undefined ? decodeEntities(m[1]) : " ";
			if (!t) continue;
			const lead = t.match(/^\s*/)?.[0] ?? "", trail = t.match(/\s*$/)?.[0] ?? "";
			const core2 = t.trim();
			if (!core2) { text += t; continue; }
			const mark = (on("i") ? "*" : "") + (on("b") ? "**" : "");
			const close = (on("b") ? "**" : "") + (on("i") ? "*" : "");
			text += lead + mark + core2 + close + trail;
		}
		text = cleanText(text.replace(/\*\*\*\*|\*\s\*(?=\S)/g, (m) => m === "****" ? "" : " "));
		if (!text) continue;
		const plain = text.replace(/\*/g, "");
		const hm = style.match(/^(?:heading|titre|t[íi]tulo|ttulo|[üu]berschrift|titolo)\s*(\d)$/i);
		if (hm) { tokens.push({ text: plain, h: Number(hm[1]) }); continue; }
		if (/^(title|titel|titre)$/i.test(style)) { tokens.push({ text: plain, h: 0 }); continue; }
		if (isSceneBreak(plain)) { tokens.push({ text: SCENE_BREAK, br: true }); continue; }
		tokens.push({ text });
	}
	if (!tokens.length) throw new Error("No text was found in this Word document.");
	const title = tagText(core, "dc:title"), author = tagText(core, "dc:creator");
	const r = splitChapters(tokens, title);
	return finishBook({ title, author, language: "", chapters: r.chapters, warnings: r.warnings, source: "Word" });
}

// ---------------------------------------------------------------- the common entry points

export function bookFromTokens(tokens: Tok[], meta: { title?: string; author?: string; source: string }): ImportedBook {
	if (!tokens.length) throw new Error("No text was found in this file. If it is a scanned PDF (pictures of pages), it needs OCR first.");
	const r = splitChapters(tokens, meta.title ?? "");
	const total = r.chapters.reduce((n, c) => n + c.words, 0);
	const warnings = [...r.warnings];
	if (total < 3000) warnings.push("This is very short for a book. Check that the whole text came through.");
	return finishBook({ title: meta.title ?? "", author: meta.author ?? "", language: "", chapters: r.chapters, warnings, source: meta.source });
}

/** Detect the format from the file name. */
export function formatOf(name: string): "pdf" | "epub" | "docx" | "md" | "txt" | null {
	const e = name.toLowerCase().match(/\.([a-z0-9]+)$/)?.[1];
	return e === "pdf" || e === "epub" || e === "docx" ? e : e === "md" || e === "markdown" ? "md" : e === "txt" || e === "text" ? "txt" : null;
}

export function importableWords(b: ImportedBook): number {
	return b.chapters.filter((c) => !c.skip).reduce((n, c) => n + c.words, 0);
}
