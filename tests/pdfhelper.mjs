// Test helper: read a PDF with pdf.js in Node, the same way src/importfile.ts does in Obsidian.
import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";
export async function readPdfForTest(bytes) {
	const doc = await pdfjs.getDocument({ data: bytes.slice(), verbosity: 0 }).promise;
	const pages = [];
	for (let n = 1; n <= doc.numPages; n++) {
		const c = await (await doc.getPage(n)).getTextContent();
		pages.push({ items: c.items.filter((i) => typeof i.str === "string").map((i) => ({ str: i.str, x: i.transform[4], y: i.transform[5], w: i.width, h: Math.abs(i.transform[3]) || i.height })) });
	}
	return pages;
}
