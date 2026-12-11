// EPUB, DOCX and print-ready PDF from the book model. No Obsidian imports: works anywhere (also tested in Node).
import { zipSync, strToU8, Zippable } from "fflate";
import { PDFDocument, PDFFont, PDFPage, StandardFonts, rgb } from "pdf-lib";
import { Book, Block, Run, escapeXml as x, typographic } from "./book";

const year = () => new Date().getFullYear();
const ty = (r: Run): Run => ({ ...r, text: typographic(r.text) });

function uuid(): string {
	const h = "0123456789abcdef";
	let s = "";
	for (let i = 0; i < 32; i++) s += h[Math.floor(Math.random() * 16)];
	return `${s.slice(0, 8)}-${s.slice(8, 12)}-4${s.slice(13, 16)}-a${s.slice(17, 20)}-${s.slice(20)}`;
}

/** Smart typography on a whole paragraph, so quotes that cross style runs still turn the right way. */
function typoRuns(runs: Run[]): Run[] {
	const joined = runs.map((r) => r.text).join("");
	const fixed = typographic(joined);
	if (fixed.length !== joined.length) return runs.map(ty);     // dashes/ellipses changed lengths: fall back per run
	const out: Run[] = [];
	let k = 0;
	for (const r of runs) { out.push({ ...r, text: fixed.slice(k, k + r.text.length) }); k += r.text.length; }
	return out;
}

// ---------------- EPUB ----------------

function xhtmlRuns(runs: Run[]): string {
	return typoRuns(runs).map((r) => {
		let t = x(r.text);
		if (r.i) t = `<em>${t}</em>`;
		if (r.b) t = `<strong>${t}</strong>`;
		return t;
	}).join("");
}

function xhtmlPage(title: string, lang: string, body: string, cls = ""): string {
	return `<?xml version="1.0" encoding="utf-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="${x(lang)}" lang="${x(lang)}">
<head><meta charset="utf-8"/><title>${x(title)}</title><link rel="stylesheet" type="text/css" href="style.css"/></head>
<body${cls ? ` class="${cls}"` : ""}>
${body}
</body>
</html>`;
}

const EPUB_CSS = `body { font-family: serif; line-height: 1.5; margin: 0 5%; }
h1 { text-align: center; font-weight: normal; font-size: 1.6em; margin: 3em 0 0.4em; page-break-before: always; }
.chapnum { text-align: center; text-transform: uppercase; letter-spacing: 0.2em; font-size: 0.8em; margin-top: 4em; }
h2 { font-size: 1.15em; margin: 1.6em 0 0.6em; }
p { margin: 0; text-indent: 1.4em; text-align: justify; }
p.first, h1 + p, h2 + p, hr + p { text-indent: 0; }
hr.scene { border: none; text-align: center; margin: 1.2em 0; }
hr.scene::after { content: "* * *"; letter-spacing: 0.5em; }
.titlepage { text-align: center; margin-top: 30%; }
.titlepage .title { font-size: 2em; margin-bottom: 0.3em; }
.titlepage .subtitle { font-style: italic; margin-bottom: 3em; }
.small { font-size: 0.8em; text-align: center; margin-top: 50%; text-indent: 0; }
.dedication { text-align: center; font-style: italic; margin-top: 35%; text-indent: 0; }
.cover { text-align: center; margin: 0; padding: 0; } .cover img { max-width: 100%; max-height: 100%; }
`;

function blocksXhtml(blocks: Block[]): string {
	const out: string[] = [];
	let first = true;
	for (const b of blocks) {
		if (b.type === "break") { out.push(`<hr class="scene"/>`); first = true; }
		else if (b.type === "h") { out.push(`<h2>${x(typographic(b.text))}</h2>`); first = true; }
		else { out.push(`<p${first ? ` class="first"` : ""}>${xhtmlRuns(b.runs)}</p>`); first = false; }
	}
	return out.join("\n");
}

export function buildEpub(book: Book, cover?: Uint8Array): Uint8Array {
	const m = book.meta, lang = m.language || "en", id = uuid();
	const files: Zippable = {};
	files["mimetype"] = [strToU8("application/epub+zip"), { level: 0 }];
	files["META-INF/container.xml"] = strToU8(`<?xml version="1.0" encoding="UTF-8"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
<rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles>
</container>`);
	const items: { id: string; href: string; type: string; props?: string; spine?: boolean; title?: string }[] = [];
	const add = (id: string, href: string, content: string | Uint8Array, type = "application/xhtml+xml", spine = true, props?: string, title?: string) => {
		files[`OEBPS/${href}`] = typeof content === "string" ? strToU8(content) : content;
		items.push({ id, href, type, spine, props, title });
	};
	add("css", "style.css", EPUB_CSS, "text/css", false);
	if (cover) {
		add("cover-image", "images/cover.png", cover, "image/png", false, "cover-image");
		add("cover", "cover.xhtml", xhtmlPage("Cover", lang, `<div class="cover"><img src="images/cover.png" alt="${x(m.title)}"/></div>`, "cover"));
	}
	add("title", "title.xhtml", xhtmlPage(m.title, lang, `<div class="titlepage"><p class="title">${x(typographic(m.title))}</p>${m.subtitle ? `<p class="subtitle">${x(typographic(m.subtitle))}</p>` : ""}<p>${x(m.author)}</p></div>`), undefined, true, undefined, "Title page");
	add("copyright", "copyright.xhtml", xhtmlPage("Copyright", lang, `<p class="small">${x(m.copyright || `Copyright © ${year()} ${m.author}. All rights reserved.`).replace(/\n/g, "<br/>")}</p>`));
	if (m.dedication) add("dedication", "dedication.xhtml", xhtmlPage("Dedication", lang, `<p class="dedication">${x(typographic(m.dedication)).replace(/\n/g, "<br/>")}</p>`));
	book.chapters.forEach((c, n) => add(`ch${n + 1}`, `chapter-${n + 1}.xhtml`,
		xhtmlPage(c.title, lang, `<p class="chapnum">Chapter ${n + 1}</p>\n<h1>${x(typographic(c.title))}</h1>\n${blocksXhtml(c.blocks)}`), undefined, true, undefined, c.title));
	const toc = items.filter((i) => i.title);
	add("nav", "nav.xhtml", xhtmlPage("Contents", lang, `<nav epub:type="toc" id="toc"><h1>Contents</h1><ol>${toc.filter((t) => t.id.startsWith("ch")).map((t) => `<li><a href="${t.href}">${x(typographic(t.title!))}</a></li>`).join("")}</ol></nav>`), undefined, false, "nav");
	files["OEBPS/toc.ncx"] = strToU8(`<?xml version="1.0" encoding="UTF-8"?>
<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1"><head><meta name="dtb:uid" content="urn:uuid:${id}"/></head>
<docTitle><text>${x(m.title)}</text></docTitle><navMap>${toc.map((t, n) => `<navPoint id="np${n + 1}" playOrder="${n + 1}"><navLabel><text>${x(t.title!)}</text></navLabel><content src="${t.href}"/></navPoint>`).join("")}</navMap></ncx>`);
	items.push({ id: "ncx", href: "toc.ncx", type: "application/x-dtbncx+xml", spine: false });
	const modified = new Date().toISOString().replace(/\.\d+Z$/, "Z");
	files["OEBPS/content.opf"] = strToU8(`<?xml version="1.0" encoding="UTF-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="bookid" xml:lang="${x(lang)}">
<metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
<dc:identifier id="bookid">urn:uuid:${id}</dc:identifier>
<dc:title>${x(m.title)}</dc:title>
<dc:creator>${x(m.author)}</dc:creator>
<dc:language>${x(lang)}</dc:language>
<meta property="dcterms:modified">${modified}</meta>
${cover ? `<meta name="cover" content="cover-image"/>` : ""}
</metadata>
<manifest>
${items.map((i) => `<item id="${i.id}" href="${i.href}" media-type="${i.type}"${i.props ? ` properties="${i.props}"` : ""}/>`).join("\n")}
</manifest>
<spine toc="ncx">
${items.filter((i) => i.spine).map((i) => `<itemref idref="${i.id}"/>`).join("\n")}
</spine>
</package>`);
	return zipSync(files);
}

// ---------------- DOCX ----------------

function docxRuns(runs: Run[]): string {
	return typoRuns(runs).map((r) => `<w:r>${r.b || r.i ? `<w:rPr>${r.b ? "<w:b/>" : ""}${r.i ? "<w:i/>" : ""}</w:rPr>` : ""}<w:t xml:space="preserve">${x(r.text)}</w:t></w:r>`).join("");
}
const para = (style: string, content: string, extra = "") => `<w:p><w:pPr><w:pStyle w:val="${style}"/>${extra}</w:pPr>${content}</w:p>`;
const text = (t: string) => `<w:r><w:t xml:space="preserve">${x(t)}</w:t></w:r>`;
const pageBreak = `<w:p><w:r><w:br w:type="page"/></w:r></w:p>`;

export function buildDocx(book: Book, trim: TrimSize = TRIMS["6x9"]): Uint8Array {
	const m = book.meta;
	const body: string[] = [];
	body.push(para("Title", text(typographic(m.title)), `<w:spacing w:before="2400"/>`));
	if (m.subtitle) body.push(para("Subtitle", text(typographic(m.subtitle))));
	body.push(para("Author", text(m.author)), pageBreak);
	for (const line of (m.copyright || `Copyright © ${year()} ${m.author}. All rights reserved.`).split("\n")) body.push(para("Small", text(line)));
	body.push(pageBreak);
	if (m.dedication) { body.push(para("Dedication", text(typographic(m.dedication)), `<w:spacing w:before="2400"/>`), pageBreak); }
	book.chapters.forEach((c, n) => {
		body.push(para("ChapterNumber", text(`Chapter ${n + 1}`), n ? `<w:pageBreakBefore/>` : ""));
		body.push(para("Heading1", text(typographic(c.title))));
		let first = true;
		for (const b of c.blocks) {
			if (b.type === "break") { body.push(para("SceneBreak", text("*  *  *"))); first = true; }
			else if (b.type === "h") { body.push(para("Heading2", text(typographic(b.text)))); first = true; }
			else { body.push(para(first ? "FirstParagraph" : "BodyText", docxRuns(b.runs))); first = false; }
		}
	});
	const tw = (inch: number) => Math.round(inch * 1440);
	const doc = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
<w:body>${body.join("")}
<w:sectPr><w:pgSz w:w="${tw(trim.w)}" w:h="${tw(trim.h)}"/><w:pgMar w:top="${tw(trim.top)}" w:right="${tw(trim.outside)}" w:bottom="${tw(trim.bottom)}" w:left="${tw(trim.inside)}" w:header="432" w:footer="432" w:gutter="0"/></w:sectPr>
</w:body></w:document>`;
	const font = `<w:rFonts w:ascii="Georgia" w:hAnsi="Georgia" w:cs="Georgia"/>`;
	const style = (id: string, name: string, ppr: string, rpr: string, basedOn = "Normal") =>
		`<w:style w:type="paragraph" w:customStyle="1" w:styleId="${id}"><w:name w:val="${name}"/><w:basedOn w:val="${basedOn}"/><w:qFormat/><w:pPr>${ppr}</w:pPr><w:rPr>${rpr}</w:rPr></w:style>`;
	const styles = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
<w:docDefaults><w:rPrDefault><w:rPr>${font}<w:sz w:val="23"/><w:lang w:val="${x(m.language || "en")}"/></w:rPr></w:rPrDefault>
<w:pPrDefault><w:pPr><w:spacing w:after="0" w:line="300" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>
<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>
${style("BodyText", "Body Text", `<w:jc w:val="both"/><w:ind w:firstLine="360"/>`, "")}
${style("FirstParagraph", "First Paragraph", `<w:jc w:val="both"/>`, "")}
${style("Title", "Title", `<w:jc w:val="center"/><w:spacing w:after="240"/>`, `<w:sz w:val="56"/>`)}
${style("Subtitle", "Subtitle", `<w:jc w:val="center"/><w:spacing w:after="720"/>`, `<w:i/><w:sz w:val="28"/>`)}
${style("Author", "Author", `<w:jc w:val="center"/>`, `<w:sz w:val="28"/>`)}
${style("Small", "Small", `<w:jc w:val="center"/>`, `<w:sz w:val="18"/>`)}
${style("Dedication", "Dedication", `<w:jc w:val="center"/>`, `<w:i/>`)}
${style("ChapterNumber", "Chapter Number", `<w:jc w:val="center"/><w:spacing w:before="2160" w:after="120"/>`, `<w:caps/><w:spacing w:val="40"/><w:sz w:val="18"/>`)}
${style("Heading1", "heading 1", `<w:keepNext/><w:jc w:val="center"/><w:spacing w:after="720"/><w:outlineLvl w:val="0"/>`, `<w:sz w:val="40"/>`)}
${style("Heading2", "heading 2", `<w:keepNext/><w:spacing w:before="360" w:after="120"/><w:outlineLvl w:val="1"/>`, `<w:b/>`)}
${style("SceneBreak", "Scene Break", `<w:jc w:val="center"/><w:spacing w:before="240" w:after="240"/>`, "")}
</w:styles>`;
	const files: Zippable = {
		"[Content_Types].xml": strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="xml" ContentType="application/xml"/>
<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>
<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>
</Types>`),
		"_rels/.rels": strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>
</Relationships>`),
		"word/_rels/document.xml.rels": strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`),
		"word/document.xml": strToU8(doc),
		"word/styles.xml": strToU8(styles),
		"docProps/core.xml": strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/">
<dc:title>${x(m.title)}</dc:title><dc:creator>${x(m.author)}</dc:creator><dc:language>${x(m.language || "en")}</dc:language></cp:coreProperties>`),
	};
	return zipSync(files);
}

// ---------------- PDF (print-ready paperback interior) ----------------

export interface TrimSize { label: string; w: number; h: number; inside: number; outside: number; top: number; bottom: number; }
export const TRIMS: Record<string, TrimSize> = {
	"5x8": { label: "5 x 8 in", w: 5, h: 8, inside: 0.75, outside: 0.5, top: 0.6, bottom: 0.7 },
	"5.5x8.5": { label: "5.5 x 8.5 in", w: 5.5, h: 8.5, inside: 0.75, outside: 0.5, top: 0.65, bottom: 0.75 },
	"6x9": { label: "6 x 9 in (most common)", w: 6, h: 9, inside: 0.8, outside: 0.55, top: 0.7, bottom: 0.8 },
	"a5": { label: "A5 (148 x 210 mm)", w: 5.83, h: 8.27, inside: 0.75, outside: 0.5, top: 0.6, bottom: 0.75 },
};

// Characters the built-in print fonts (WinAnsi) can show, beyond Latin-1.
const WINANSI_EXTRA = new Set("€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ");

/** Replace characters the print font can't show. Returns the text and how many characters had to be replaced. */
export function printSafe(s: string): { text: string; lost: number } {
	let lost = 0, out = "";
	for (const ch of s) {
		const c = ch.codePointAt(0)!;
		if ((c >= 0x20 && c <= 0x7e) || (c >= 0xa0 && c <= 0xff) || WINANSI_EXTRA.has(ch)) { out += ch; continue; }
		if (c === 0x2009 || c === 0x202f || c === 0x200a) { out += " "; continue; }
		const base = ch.normalize("NFD").replace(/[̀-ͯ]/g, "");
		if (base && [...base].every((b) => { const k = b.codePointAt(0)!; return k >= 0x20 && k <= 0xff; })) { out += base; continue; }
		out += "?"; lost++;
	}
	return { text: out, lost };
}

interface Seg { text: string; font: PDFFont; }
interface Word { segs: Seg[]; width: number; }

export interface PdfResult { bytes: Uint8Array; pages: number; lostChars: number; }

export async function buildPdf(book: Book, trim: TrimSize = TRIMS["6x9"], opts: { fontSize?: number; rectoChapters?: boolean } = {}): Promise<PdfResult> {
	const pdf = await PDFDocument.create();
	pdf.setTitle(book.meta.title); pdf.setAuthor(book.meta.author); pdf.setLanguage(book.meta.language || "en");
	pdf.setCreator("Story Companion");
	const F = {
		r: await pdf.embedFont(StandardFonts.TimesRoman),
		i: await pdf.embedFont(StandardFonts.TimesRomanItalic),
		b: await pdf.embedFont(StandardFonts.TimesRomanBold),
		bi: await pdf.embedFont(StandardFonts.TimesRomanBoldItalic),
	};
	const fontOf = (r: Run) => (r.b && r.i ? F.bi : r.b ? F.b : r.i ? F.i : F.r);
	// pdf-lib's widthOfTextAtSize applies kerning but drawText doesn't, so measure glyph by glyph (no kerning)
	const glyphW = new Map<PDFFont, Map<string, number>>();
	const measure = (font: PDFFont, t: string, s: number) => {
		let m = glyphW.get(font);
		if (!m) { m = new Map(); glyphW.set(font, m); }
		let w = 0;
		for (const ch of t) {
			let g = m.get(ch);
			if (g === undefined) { g = font.widthOfTextAtSize(ch, 1000); m.set(ch, g); }
			w += g;
		}
		return (w * s) / 1000;
	};
	const PT = 72, W = trim.w * PT, H = trim.h * PT;
	const size = opts.fontSize ?? 11, lead = size * 1.38, indent = size * 1.6;
	const textW = W - (trim.inside + trim.outside) * PT;
	let lost = 0;
	const safe = (s: string) => { const r = printSafe(s); lost += r.lost; return r.text; };

	let page!: PDFPage, y = 0, pageNo = 0;
	const pageNumbers: { page: PDFPage; n: number; show: boolean }[] = [];
	const left = () => (pageNo % 2 === 1 ? trim.inside : trim.outside) * PT;     // odd pages are right-hand (recto): gutter on the left
	const newPage = (showNumber = true) => {
		page = pdf.addPage([W, H]); pageNo++;
		pageNumbers.push({ page, n: pageNo, show: showNumber });
		y = H - trim.top * PT - size;
	};
	const centered = (t: string, font: PDFFont, s: number, yy: number, color = rgb(0, 0, 0)) => {
		const tt = safe(t);
		const w = measure(font, tt, s);
		page.drawText(tt, { x: left() + (textW - w) / 2, y: yy, size: s, font, color });
	};
	const wrapCentered = (t: string, font: PDFFont, s: number, yy: number, lh: number): number => {
		const words = safe(t).split(/\s+/);
		let line = "";
		for (const w of words) {
			const test = line ? `${line} ${w}` : w;
			if (measure(font, test, s) > textW && line) { centered(line, font, s, yy); yy -= lh; line = w; } else line = test;
		}
		if (line) { centered(line, font, s, yy); yy -= lh; }
		return yy;
	};

	// front matter
	const m = book.meta;
	newPage(false);
	let ty2 = wrapCentered(typographic(m.title), F.r, size * 2.4, H * 0.68, size * 2.9);
	if (m.subtitle) ty2 = wrapCentered(typographic(m.subtitle), F.i, size * 1.3, ty2 - size, size * 1.7);
	centered(m.author, F.r, size * 1.3, H * 0.3);
	newPage(false);
	let cy = trim.bottom * PT + size * 8;
	for (const l of (m.copyright || `Copyright © ${year()} ${m.author}. All rights reserved.`).split("\n").reverse()) { centered(l, F.r, size * 0.8, cy); cy += size * 1.2; }
	if (m.dedication) { newPage(false); wrapCentered(typographic(m.dedication), F.i, size, H * 0.62, lead); newPage(false); }

	const bottomLimit = trim.bottom * PT;
	const words = (runs: Run[]): Word[] => {
		const out: Word[] = [];
		let cur: Word | null = null;
		for (const r of typoRuns(runs)) {
			const font = fontOf(r);
			const parts = safe(r.text).split(/(\s+)/);
			for (const p of parts) {
				if (!p) continue;
				if (/^\s+$/.test(p)) { cur = null; continue; }
				if (!cur) { cur = { segs: [], width: 0 }; out.push(cur); }
				cur.segs.push({ text: p, font });
				cur.width += measure(font, p, size);
			}
		}
		return out;
	};
	const space = measure(F.r, " ", size);
	const drawLine = (line: Word[], x0: number, width: number, justify: boolean) => {
		const natural = line.reduce((a, w) => a + w.width, 0);
		const gap = justify && line.length > 1 ? (width - natural) / (line.length - 1) : space;
		let xx = x0;
		for (const w of line) {
			for (const s of w.segs) { page.drawText(s.text, { x: xx, y, size, font: s.font }); xx += measure(s.font, s.text, size); }
			xx += gap;
		}
	};
	const paragraph = (runs: Run[], first: boolean) => {
		const ws = words(runs);
		let i = 0, firstLine = true;
		while (i < ws.length) {
			const ind = firstLine && !first ? indent : 0;
			const avail = textW - ind;
			const line: Word[] = [];
			let w = 0;
			while (i < ws.length && (line.length === 0 || w + space + ws[i].width <= avail)) {
				w += (line.length ? space : 0) + ws[i].width; line.push(ws[i]); i++;
			}
			if (y < bottomLimit) newPage();
			const last = i >= ws.length;
			const tooLoose = !last && line.length > 1 && (avail - w) / (line.length - 1) > space * 3;   // a long word follows: don't stretch absurdly
			drawLine(line, left() + ind, avail, !last && !tooLoose);
			y -= lead; firstLine = false;
		}
	};

	for (const [n, c] of book.chapters.entries()) {
		newPage(false);
		if (opts.rectoChapters && pageNo % 2 === 0) newPage(false);        // start each chapter on a right-hand page
		y = H - H * 0.3;
		centered(`CHAPTER ${n + 1}`, F.r, size * 0.8, y, rgb(0.3, 0.3, 0.3)); y -= size * 2.4;
		y = wrapCentered(typographic(c.title), F.r, size * 1.8, y, size * 2.3) - size * 2.2;
		let first = true;
		for (const b of c.blocks) {
			if (b.type === "break") {
				y -= lead * 0.4; if (y < bottomLimit) newPage();
				centered("*   *   *", F.r, size, y); y -= lead * 1.4; first = true;
			} else if (b.type === "h") {
				y -= lead * 0.6; if (y < bottomLimit + lead * 2) newPage();
				page.drawText(safe(typographic(b.text)), { x: left(), y, size, font: F.b }); y -= lead * 1.2; first = true;
			} else { paragraph(b.runs, first); first = false; }
		}
	}

	for (const p of pageNumbers) if (p.show) {
		const t = String(p.n);
		const w = measure(F.r, t, size * 0.85);
		const lx = (p.n % 2 === 1 ? trim.inside : trim.outside) * PT;
		p.page.drawText(t, { x: lx + (textW - w) / 2, y: trim.bottom * PT * 0.5, size: size * 0.85, font: F.r });
	}
	return { bytes: await pdf.save(), pages: pageNo, lostChars: lost };
}
