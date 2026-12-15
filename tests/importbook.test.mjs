import { test } from "node:test";
import assert from "node:assert/strict";
import { zipSync, strToU8 } from "fflate";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { pdfTokens, splitChapters, parseEpub, parseDocx, textTokens, htmlTokens } from "../src/importbook.ts";

const SENT = ["The rain had not stopped for three days.", "Mara counted the steps to the door and did not look back.", "\"You should not have come,\" he said quietly.", "Nobody answered, because there was nothing left to say.", "A gull screamed somewhere above the harbour wall."];
const para = (n) => Array.from({ length: n }, (_, i) => SENT[i % SENT.length]).join(" ");

async function makePdf(chapters) {
	const pdf = await PDFDocument.create();
	const font = await pdf.embedFont(StandardFonts.TimesRoman);
	const bold = await pdf.embedFont(StandardFonts.TimesRomanBold);
	let pageNo = 0, page, y;
	const newPage = () => { page = pdf.addPage([400, 600]); pageNo++; y = 540; page.drawText("THE LONG WATER", { x: 150, y: 575, size: 8, font }); page.drawText(String(pageNo), { x: 195, y: 25, size: 9, font }); };
	const wrap = (text, size, width) => { const words = text.split(" "), lines = []; let cur = ""; for (const w of words) { const t = cur ? cur + " " + w : w; if (font.widthOfTextAtSize(t, size) > width) { lines.push(cur); cur = w; } else cur = t; } if (cur) lines.push(cur); return lines; };
	newPage();
	page.drawText("The Long Water", { x: 100, y: 300, size: 28, font: bold });
	for (const ch of chapters) {
		newPage();
		page.drawText(`Chapter ${ch.n}`, { x: 130, y: 500, size: 22, font: bold });
		if (ch.name) page.drawText(ch.name, { x: 130, y: 470, size: 16, font: bold });
		y = 420;
		for (const p of ch.paras) {
			const lines = wrap(p, 11, 300);
			lines.forEach((l, i) => {
				if (y < 60) newPage();
				page.drawText(l, { x: i === 0 ? 70 : 50, y, size: 11, font });
				y -= 15;
			});
		}
	}
	return new Uint8Array(await pdf.save());
}

test("PDF: chapters, headers and page numbers removed, paragraphs rebuilt", async () => {
	const chapters = [1, 2, 3, 4].map((n) => ({ n, name: ["The Door", "Salt", "The Wall", "Low Tide"][n - 1], paras: [para(7), para(5), para(9), para(6), para(8)] }));
	const bytes = await makePdf(chapters);
	const { readPdfForTest } = await import("./pdfhelper.mjs");
	const pages = await readPdfForTest(bytes);
	const toks = pdfTokens(pages);
	assert.ok(!toks.some((t) => /LONG WATER/i.test(t.text) && t.text.length < 30 && t.text !== "The Long Water"), "running header removed");
	assert.ok(!toks.some((t) => /^\d{1,2}$/.test(t.text)), "page numbers removed");
	const r = splitChapters(toks);
	const real = r.chapters.filter((c) => !c.skip);
	assert.equal(real.length, 4, JSON.stringify(r.chapters.map((c) => [c.title, c.words, c.skip])));
	assert.deepEqual(real.map((c) => c.title), ["The Door", "Salt", "The Wall", "Low Tide"]);
	assert.equal(real[0].paragraphs.length, 5);
});

test("chapter headings: Chapter N, Prologue, number-only sequences", () => {
	const body = (n) => Array.from({ length: 4 }, () => ({ text: para(n) }));
	const t = [{ text: "Prologue" }, ...body(4), { text: "Chapter One" }, { text: "Arrival" }, ...body(5), { text: "Chapter 2: The Wall" }, ...body(5), { text: "CHAPTER III" }, ...body(5)];
	const r = splitChapters(t);
	assert.deepEqual(r.chapters.map((c) => c.title), ["Prologue", "Arrival", "The Wall", "Chapter III"]);
	const nums = [{ text: "1" }, ...body(6), { text: "2" }, ...body(6), { text: "3" }, ...body(6)];
	assert.equal(splitChapters(nums).chapters.length, 3);
	assert.equal(splitChapters(body(6).concat(body(6))).method, "no headings found");
});

test("table of contents lines are not chapters", () => {
	const t = [{ text: "Contents" }, { text: "Chapter 1 ........ 5" }, { text: "Chapter 2 ........ 19" }, { text: "Chapter 1" }, ...Array.from({ length: 4 }, () => ({ text: para(6) })), { text: "Chapter 2" }, ...Array.from({ length: 4 }, () => ({ text: para(6) }))];
	const r = splitChapters(t);
	assert.equal(r.chapters.filter((c) => !c.skip).length, 2);
});

test("text and markdown", () => {
	const md = textTokens("# Book\n\n## One\n\nHello *there*.\n\n***\n\nNext.\n\n## Two\n\nMore.", true);
	assert.deepEqual(md.map((t) => t.h ?? (t.br ? "br" : "p")), [1, 2, "p", "br", "p", 2, "p"]);
	const txt = textTokens("Line one\nstill one.\n\nSecond.", false);
	assert.deepEqual(txt.map((t) => t.text), ["Line one still one.", "Second."]);
});

test("html: italics, scene breaks, entities, headings", () => {
	const t = htmlTokens(`<html><head><title>x</title></head><body><h2>Chapter <i>One</i></h2><p>She said <em>no</em> &amp; left.</p>\n<p class="c">* * *</p><p>Next<br/>line &#8212; end.</p><hr/></body></html>`);
	assert.deepEqual(t, [{ text: "Chapter One", h: 2 }, { text: "She said *no* & left." }, { text: "* * *", br: true }, { text: "Next line — end." }, { text: "* * *", br: true }]);
});

test("EPUB: spine chapters, front matter skipped, DRM refused", () => {
	const xhtml = (title, n) => `<html><body><h1>${title}</h1>${Array.from({ length: n }, () => `<p>${para(5)}</p>`).join("")}</body></html>`;
	const files = {
		"mimetype": strToU8("application/epub+zip"),
		"META-INF/container.xml": strToU8(`<container><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>`),
		"OEBPS/content.opf": strToU8(`<package><metadata><dc:title>The Long Water</dc:title><dc:creator>A. Writer</dc:creator><dc:language>en</dc:language></metadata><manifest><item id="a" href="copy.xhtml" media-type="application/xhtml+xml"/><item id="b" href="c1.xhtml" media-type="application/xhtml+xml"/><item id="c" href="c2.xhtml" media-type="application/xhtml+xml"/><item id="d" href="c3.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="a"/><itemref idref="b"/><itemref idref="c"/><itemref idref="d"/></spine></package>`),
		"OEBPS/copy.xhtml": strToU8(xhtml("Copyright", 1)),
		"OEBPS/c1.xhtml": strToU8(xhtml("The Door", 4)),
		"OEBPS/c2.xhtml": strToU8(xhtml("Salt", 4)),
		"OEBPS/c3.xhtml": strToU8(xhtml("The Wall", 4)),
	};
	const b = parseEpub(zipSync(files));
	assert.equal(b.title, "The Long Water"); assert.equal(b.author, "A. Writer");
	assert.deepEqual(b.chapters.map((c) => [c.title, c.skip]), [["Copyright", true], ["The Door", false], ["Salt", false], ["The Wall", false]]);
	const drm = { ...files, "META-INF/encryption.xml": strToU8(`<encryption><EncryptedData><EncryptionMethod Algorithm="http://www.w3.org/2001/04/xmlenc#aes128-cbc"/></EncryptedData></encryption>`) };
	assert.throws(() => parseEpub(zipSync(drm)), /copy-protected/);
});

test("DOCX: headings and italics", () => {
	const p = (style, text, i) => `<w:p>${style ? `<w:pPr><w:pStyle w:val="${style}"/></w:pPr>` : ""}<w:r>${i ? "<w:rPr><w:i/></w:rPr>" : ""}<w:t xml:space="preserve">${text}</w:t></w:r></w:p>`;
	const body = (t) => p("", para(6)) + p("", t, true);
	const xml = `<w:document><w:body>${p("Heading1", "One")}${body("Whisper")}${p("Heading1", "Two")}${body("Echo")}${p("Heading1", "Three")}${body("Wave")}</w:body></w:document>`;
	const b = parseDocx(zipSync({ "word/document.xml": strToU8(xml), "docProps/core.xml": strToU8("<cp><dc:title>My Book</dc:title><dc:creator>Me</dc:creator></cp>") }));
	assert.equal(b.title, "My Book");
	assert.deepEqual(b.chapters.map((c) => c.title), ["One", "Two", "Three"]);
	assert.equal(b.chapters[1].paragraphs[1], "*Echo*");
});

import { chapterFacts, digest, parseAnalysis } from "../src/analysis.ts";

test("analysis: digest merges people across chapters, facts only for names with notes", () => {
	const a1 = parseAnalysis({ summary: "Mara arrives.", events: ["arrives"], characters: [{ name: "Mara", facts: ["has red hair"] }, { name: "Tom", facts: ["is a fisherman"] }], places: [{ name: "The Harbour", fact: "cold and grey" }], world: ["It rains always"], timeline: [{ when: "Monday", event: "Mara arrives" }] });
	const a2 = parseAnalysis({ summary: "Mara leaves.", characters: [{ name: "mara", facts: ["is afraid of water"] }], places: [] });
	const d = digest([{ title: "One", summary: "Mara arrives.", a: a1 }, { title: "Two", summary: "Mara leaves.", a: a2 }]);
	assert.match(d, /1\. One: Mara arrives\./);
	assert.match(d, /- Mara \(in 2 chapters\): has red hair \(ch\. 1\); is afraid of water \(ch\. 2\)/);
	const f = chapterFacts(a1, new Set(["mara"]), new Set());
	assert.deepEqual(f.map((x) => x.subject + "/" + x.kind), ["Mara/character", "World/world", "Timeline/timeline"]);
	assert.deepEqual(parseAnalysis("garbage").characters, []);
});
