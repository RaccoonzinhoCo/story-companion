// Reads a manuscript file (PDF, EPUB, DOCX, Markdown, text) into an ImportedBook.
import { ImportedBook, PdfPage, bookFromTokens, formatOf, parseDocx, parseEpub, pdfTokens, textTokens } from "./importbook";

interface PdfLib {
	getDocument(src: { data: Uint8Array; useSystemFonts?: boolean; isEvalSupported?: boolean; verbosity?: number }): { promise: Promise<PdfDoc>; destroy(): Promise<void> };
}
interface PdfDoc {
	numPages: number;
	getPage(n: number): Promise<{ getTextContent(): Promise<{ items: unknown[] }>; cleanup(): void }>;
	getMetadata(): Promise<{ info?: Record<string, unknown> }>;
}

/** pdf.js runs its "worker" on the main thread here: Obsidian plugins are a single file, so there is no worker file to load. */
async function loadPdfJs(): Promise<PdfLib> {
	const g = window as unknown as Record<string, unknown>;
	if (!g.pdfjsWorker) g.pdfjsWorker = await import("pdfjs-dist/legacy/build/pdf.worker.mjs");
	return (await import("pdfjs-dist/legacy/build/pdf.mjs")) as unknown as PdfLib;
}

export async function readPdf(data: Uint8Array, onPage?: (n: number, total: number) => void): Promise<{ pages: PdfPage[]; title: string; author: string }> {
	const lib = await loadPdfJs();
	const task = lib.getDocument({ data: data.slice(), useSystemFonts: false, isEvalSupported: false, verbosity: 0 });
	let doc: PdfDoc;
	try { doc = await task.promise; } catch (e) {
		const m = (e as Error).message ?? "";
		if (/password/i.test(m)) throw new Error("This PDF is password protected. Remove the password first, then import it.");
		throw new Error("This PDF couldn't be read. It may be damaged.");
	}
	const pages: PdfPage[] = [];
	for (let n = 1; n <= doc.numPages; n++) {
		const page = await doc.getPage(n);
		const content = await page.getTextContent();
		const items: PdfPage["items"] = [];
		for (const raw of content.items) {
			const it = raw as { str?: string; transform?: number[]; width?: number; height?: number };
			if (typeof it.str !== "string" || !it.transform) continue;
			const h = Math.abs(it.transform[3]) || Math.abs(it.height ?? 0) || 10;
			items.push({ str: it.str, x: it.transform[4], y: it.transform[5], w: it.width ?? 0, h });
		}
		pages.push({ items });
		page.cleanup();
		onPage?.(n, doc.numPages);
		if (n % 10 === 0) await new Promise((r) => window.setTimeout(r, 0));     // let the screen breathe
	}
	let title = "", author = "";
	try {
		const info = (await doc.getMetadata()).info ?? {};
		title = typeof info.Title === "string" ? info.Title.trim() : "";
		author = typeof info.Author === "string" ? info.Author.trim() : "";
	} catch { /* no metadata */ }
	await task.destroy();
	return { pages, title, author };
}

export async function readManuscript(name: string, data: ArrayBuffer, onPage?: (n: number, total: number) => void): Promise<ImportedBook> {
	const fmt = formatOf(name);
	const bytes = new Uint8Array(data);
	let base = name.replace(/\.[^.]+$/, "").replace(/[-_]+/g, " ").replace(/\s+/g, " ").trim();
	if (base === base.toLowerCase()) base = base.replace(/(^|\s)(\p{L})/gu, (_, a: string, b: string) => a + b.toUpperCase());
	let book: ImportedBook;
	if (fmt === "epub") book = parseEpub(bytes);
	else if (fmt === "docx") book = parseDocx(bytes);
	else if (fmt === "pdf") {
		const r = await readPdf(bytes, onPage);
		if (!r.pages.some((p) => p.items.length)) throw new Error("This PDF has no text in it: it is probably scanned pictures of pages. Run it through an OCR tool first (many free ones exist), then import the result.");
		book = bookFromTokens(pdfTokens(r.pages), { title: r.title, author: r.author, source: "PDF" });
	} else if (fmt === "md" || fmt === "txt") {
		book = bookFromTokens(textTokens(new TextDecoder("utf-8").decode(bytes), fmt === "md"), { source: fmt === "md" ? "Markdown" : "text" });
	} else throw new Error("This file type can't be imported. Use PDF, EPUB, DOCX, Markdown or text.");
	if (!book.title.trim() || /^(untitled|microsoft word)/i.test(book.title)) book.title = base;
	return book;
}
