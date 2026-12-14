import { App, Modal, Notice, Setting, TFile, TFolder, normalizePath } from "obsidian";
import { Book, BookMeta, parseChapter, wordCount } from "./book";
import { TRIMS, buildDocx, buildEpub, buildPdf } from "./export";
import { CoverOptions, PALETTES, TEMPLATES, drawFront, drawWrap, wrapSize } from "./cover";
import { chapterFiles } from "./story";
import { checkBook } from "./bookcheck";
import { obj, safeFileName, str, strs } from "./text";

export const PUBLISH = "Publish";

// ---------- shared helpers ----------

export function storyNote(app: App, root: TFolder): TFile | null {
	const f = app.vault.getAbstractFileByPath(normalizePath(`${root.path}/Story.md`));
	return f instanceof TFile ? f : null;
}

export function storyMeta(app: App, root: TFolder): Record<string, unknown> {
	const f = storyNote(app, root);
	return obj(f ? app.metadataCache.getFileCache(f)?.frontmatter : null);
}

export async function saveStoryMeta(app: App, root: TFolder, values: Record<string, unknown>) {
	let f = storyNote(app, root);
	if (!f) f = await app.vault.create(normalizePath(`${root.path}/Story.md`), `# ${root.name}\n`);
	await app.fileManager.processFrontMatter(f, (fm: Record<string, unknown>) => { for (const [k, v] of Object.entries(values)) fm[k] = v; });
}

async function writeBinary(app: App, path: string, data: ArrayBuffer | Uint8Array) {
	const p = normalizePath(path);
	const folder = p.split("/").slice(0, -1).join("/");
	if (folder && !app.vault.getAbstractFileByPath(folder)) await app.vault.createFolder(folder);
	const buf = data instanceof Uint8Array ? data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer : data;
	const existing = app.vault.getAbstractFileByPath(p);
	if (existing instanceof TFile) await app.vault.modifyBinary(existing, buf);
	else await app.vault.createBinary(p, buf);
}

export async function writeText(app: App, path: string, text: string): Promise<TFile> {
	const p = normalizePath(path);
	const folder = p.split("/").slice(0, -1).join("/");
	if (folder && !app.vault.getAbstractFileByPath(folder)) await app.vault.createFolder(folder);
	const existing = app.vault.getAbstractFileByPath(p);
	if (existing instanceof TFile) { await app.vault.process(existing, () => text); return existing; }
	return app.vault.create(p, text);
}

function canvasPng(canvas: HTMLCanvasElement): Promise<ArrayBuffer> {
	return new Promise((resolve, reject) => canvas.toBlob((b) => {
		if (b) b.arrayBuffer().then(resolve, reject);
		else reject(new Error("Couldn't create the image"));
	}, "image/png"));
}

export async function loadImage(app: App, path: string): Promise<HTMLImageElement | null> {
	const f = app.vault.getAbstractFileByPath(path);
	if (!(f instanceof TFile)) return null;
	const img = new Image();
	img.src = app.vault.getResourcePath(f);
	try { await img.decode(); return img; } catch { return null; }
}

/** Collect the book from the story folder. */
export async function collectBook(app: App, root: TFolder, meta: BookMeta, onlyWritten: boolean): Promise<{ book: Book; skipped: number }> {
	const chapters = [];
	let skipped = 0;
	for (const f of chapterFiles(app, root)) {
		const fm = app.metadataCache.getFileCache(f)?.frontmatter;
		if (onlyWritten && fm?.status !== "written") { skipped++; continue; }
		const c = parseChapter(await app.vault.read(f), f.name);
		if (!c.blocks.some((b) => b.type === "p")) { skipped++; continue; }    // only a plan, nothing written yet
		chapters.push(c);
	}
	return { book: { meta, chapters }, skipped };
}

// ---------- Export ----------

interface ExportChoices {
	title: string; subtitle: string; author: string; language: string; dedication: string; copyright: string;
	trim: string; epub: boolean; pdf: boolean; docx: boolean; onlyWritten: boolean; recto: boolean; aiLine: boolean;
}

export const AI_LINE = "Parts of this book were written with the help of AI.";

export class ExportModal extends Modal {
	constructor(app: App, private root: TFolder) { super(app); }

	onOpen() {
		const fm = storyMeta(this.app, this.root);
		const v = {
			title: str(fm.title, this.root.name), subtitle: str(fm.subtitle), author: str(fm.author),
			language: str(fm.language, "en"), dedication: str(fm.dedication), copyright: str(fm.copyright),
			trim: str(fm["print-trim"], "6x9"), epub: true, pdf: true, docx: true, onlyWritten: false, recto: false, aiLine: true,
		};
		const { contentEl: el } = this;
		this.setTitle("Export book");
		this.modalEl.addClass("sc-dialog", "sc-export-dialog");
		el.addClass("sc-modal");
		el.createEl("p", { cls: "sc-muted", text: `Chapters are taken from the "Chapters" folder in order, without plan boxes, comments or links. Files go to "${this.root.name}/${PUBLISH}".` });
		new Setting(el).setName("Title").addText((t) => t.setValue(v.title).onChange((x) => (v.title = x)));
		new Setting(el).setName("Subtitle").setDesc("Optional").addText((t) => t.setValue(v.subtitle).onChange((x) => (v.subtitle = x)));
		new Setting(el).setName("Author name").addText((t) => t.setValue(v.author).setPlaceholder("Your pen name").onChange((x) => (v.author = x)));
		new Setting(el).setName("Language code").setDesc("en, it, es, fr, de, pt... (for e-readers and hyphenation)")
			.addText((t) => t.setValue(v.language).onChange((x) => (v.language = x.trim() || "en")));
		new Setting(el).setName("Dedication").setDesc("Optional").addTextArea((t) => t.setValue(v.dedication).onChange((x) => (v.dedication = x)));
		new Setting(el).setName("Copyright page").setDesc("Leave empty for \"Copyright © year author. All rights reserved.\"")
			.addTextArea((t) => t.setValue(v.copyright).onChange((x) => (v.copyright = x)));
		const aiChapters = chapterFiles(this.app, this.root).filter((f) => this.app.metadataCache.getFileCache(f)?.frontmatter?.["ai-written"] === true);
		if (aiChapters.length) {
			const warn = el.createDiv({ cls: "sc-ai-warning" });
			warn.createDiv({ cls: "sc-ai-title", text: `${aiChapters.length} chapter${aiChapters.length === 1 ? " was" : "s were"} written by AI` });
			warn.createDiv({ cls: "sc-ai-text", text: "Stores ask about this when you publish. On Amazon KDP, answer \"Yes\" to the AI-generated content question for text. "
				+ "Chapters: " + aiChapters.map((f) => f.basename).join(", ") + ". After you've rewritten a chapter in your own words, remove \"ai-written\" from its properties." });
			new Setting(el).setName("Say so on the copyright page").setDesc(AI_LINE)
				.addToggle((tg) => tg.setValue(v.aiLine).onChange((x) => (v.aiLine = x)));
		} else v.aiLine = false;
		new Setting(el).setName("Formats").setHeading();
		new Setting(el).setName("EPUB (e-readers, phones, stores)").addToggle((t) => t.setValue(v.epub).onChange((x) => (v.epub = x)));
		new Setting(el).setName("Print-ready PDF (paperback interior)").addToggle((t) => t.setValue(v.pdf).onChange((x) => (v.pdf = x)));
		new Setting(el).setName("Trim size (PDF and DOCX)").addDropdown((d) => {
			for (const [k, t] of Object.entries(TRIMS)) d.addOption(k, t.label);
			d.setValue(v.trim).onChange((x) => (v.trim = x));
		});
		new Setting(el).setName("Start chapters on right-hand pages").setDesc("Traditional, but adds blank pages.").addToggle((t) => t.setValue(v.recto).onChange((x) => (v.recto = x)));
		new Setting(el).setName("DOCX (Word, editors, KDP)").addToggle((t) => t.setValue(v.docx).onChange((x) => (v.docx = x)));
		new Setting(el).setName("Only chapters marked \"written\"").setDesc("\"Finish chapter\" marks a chapter as written. Off = every chapter that has text.")
			.addToggle((t) => t.setValue(v.onlyWritten).onChange((x) => (v.onlyWritten = x)));
		const warn = el.createDiv({ cls: "sc-ai-warning sc-hidden sc-precheck" });
		let warned = false;
		new Setting(el).addButton((b) => b.setButtonText("Export").setCta().onClick(() => void (async () => {
			if (!v.author.trim()) { new Notice("Add the author name first."); return; }
			if (!warned) {                                  // a last look for leftover notes and repeated titles (free, on this device)
				const { book } = await collectBook(this.app, this.root, { title: v.title, subtitle: "", author: v.author, language: v.language, dedication: "", copyright: "" }, v.onlyWritten);
				const chk = checkBook(book.chapters.map((c) => ({ name: c.title, title: c.title, text: c.blocks.filter((x) => x.type === "p").map((x) => (x.type === "p" ? x.runs.map((r) => r.text).join("") : "")).join("\n\n") })));
				if (chk.notes.length || chk.duplicateTitles.length) {
					warned = true;
					warn.empty();
					warn.removeClass("sc-hidden");
					warn.createDiv({ cls: "sc-ai-title", text: "Check these before exporting" });
					for (const n of chk.notes) warn.createDiv({ cls: "sc-ai-text", text: `Leftover note in "${n.chapter}": "${n.line.slice(0, 120)}"` });
					for (const d of chk.duplicateTitles) warn.createDiv({ cls: "sc-ai-text", text: `The title "${d.title}" is used ${d.names.length} times.` });
					warn.createDiv({ cls: "sc-ai-text", text: "Use \"Free book checks\" in the panel to find and remove them, or export anyway." });
					b.setButtonText("Export anyway");
					warn.scrollIntoView({ block: "center" });
					return;
				}
			}
			b.setDisabled(true).setButtonText("Exporting…");
			try { this.done(await this.run(v)); } catch (e) { new Notice(`Export failed: ${(e as Error).message}`, 10000); b.setDisabled(false).setButtonText("Export"); }
		})()));
	}

	/** Replace the form with the list of files made, each with a button to open or share it (Obsidian hides EPUB/PDF/DOCX files on phones). */
	private done(files: { label: string; path: string }[]) {
		const { contentEl: el } = this;
		el.empty();
		this.setTitle("Your book is ready");
		el.createEl("p", { cls: "sc-muted", text: `Saved in the "${this.root.name}/${PUBLISH}" folder. Tap a file to open it, or to share it with another app (e-reader, email, cloud storage).` });
		for (const f of files) {
			new Setting(el).setName(f.label).setDesc(f.path.split("/").pop() ?? f.path)
				.addButton((b) => b.setButtonText("Open / share").setCta().onClick(() => {
					const a = this.app as unknown as { openWithDefaultApp?: (p: string) => Promise<void> };
					if (a.openWithDefaultApp) void a.openWithDefaultApp(f.path);
					else new Notice(`The file is at ${f.path}`);
				}));
		}
		new Setting(el).addButton((b) => b.setButtonText("Close").onClick(() => this.close()));
	}

	private async run(v: ExportChoices): Promise<{ label: string; path: string }[]> {
		const app = this.app, root = this.root;
		await saveStoryMeta(app, root, { title: v.title, subtitle: v.subtitle, author: v.author, language: v.language, dedication: v.dedication, copyright: v.copyright, "print-trim": v.trim });
		let copyright = v.copyright.trim();
		if (v.aiLine) copyright = `${copyright || `Copyright © ${new Date().getFullYear()} ${v.author.trim()}. All rights reserved.`}\n\n${AI_LINE}`;
		const meta: BookMeta = { title: v.title.trim(), subtitle: v.subtitle.trim(), author: v.author.trim(), language: v.language, dedication: v.dedication.trim(), copyright };
		const { book, skipped } = await collectBook(app, root, meta, v.onlyWritten);
		if (!book.chapters.length) throw new Error("No chapters with text yet.");
		const base = `${root.path}/${PUBLISH}/${safeFileName(meta.title)}`;
		const made: string[] = [];
		const files: { label: string; path: string }[] = [];
		const coverFile = app.vault.getAbstractFileByPath(normalizePath(`${root.path}/${PUBLISH}/cover-ebook.png`));
		if (v.epub) {
			const cover = coverFile instanceof TFile ? new Uint8Array(await app.vault.readBinary(coverFile)) : undefined;
			await writeBinary(app, `${base}.epub`, buildEpub(book, cover)); made.push("EPUB" + (cover ? " (with cover)" : ""));
			files.push({ label: "EPUB (e-readers, phones)", path: `${base}.epub` });
		}
		if (v.docx) { await writeBinary(app, `${base}.docx`, buildDocx(book, TRIMS[v.trim])); made.push("DOCX"); files.push({ label: "DOCX (Word)", path: `${base}.docx` }); }
		let extra = "";
		if (v.pdf) {
			const r = await buildPdf(book, TRIMS[v.trim], { rectoChapters: v.recto });
			await writeBinary(app, `${base} (print ${v.trim}).pdf`, r.bytes);
			await saveStoryMeta(app, root, { "print-pages": r.pages });
			made.push(`PDF (${r.pages} pages)`);
			files.push({ label: `Print-ready PDF (${r.pages} pages)`, path: `${base} (print ${v.trim}).pdf` });
			if (r.lostChars) extra = ` ${r.lostChars} character(s) can't be shown by the print font and became "?": check the PDF.`;
		}
		new Notice(`Exported ${book.chapters.length} chapters (${wordCount(book).toLocaleString()} words): ${made.join(", ")}.${skipped ? ` ${skipped} chapter(s) without text were skipped.` : ""}${extra}`, 12000);
		// Obsidian hides files it can't edit (EPUB, PDF, DOCX) unless this is on: turn it on so they show in the file list
		try {
			const vault = app.vault as unknown as { getConfig?: (k: string) => unknown; setConfig?: (k: string, v: unknown) => void };
			if (vault.getConfig?.("showUnsupportedFiles") === false) vault.setConfig?.("showUnsupportedFiles", true);
		} catch { /* not available: the Open buttons still work */ }
		return files;
	}

	onClose() { this.contentEl.empty(); }
}

// ---------- Cover ----------

export class CoverModal extends Modal {
	private o!: CoverOptions & { imagePath: string };
	private preview!: HTMLCanvasElement;

	constructor(app: App, private root: TFolder) { super(app); }

	async onOpen() {
		const fm = storyMeta(this.app, this.root);
		const saved = obj(fm.cover);
		this.o = {
			template: str(saved.template, "sea"), palette: str(saved.palette, "night"), seed: Number(saved.seed) || 7,
			title: str(fm.title, this.root.name), subtitle: str(fm.subtitle), author: str(fm.author),
			tagline: str(saved.tagline, str(fm.tagline)), imagePath: str(saved.image), image: null,
		};
		if (this.o.imagePath) this.o.image = await loadImage(this.app, this.o.imagePath);
		const { contentEl: el } = this;
		this.setTitle("Design a cover");
		el.addClass("sc-modal"); el.addClass("sc-cover-modal");
		this.modalEl.addClass("sc-cover-dialog", "sc-dialog");
		const wrap = el.createDiv({ cls: "sc-cover-wrap" });
		this.preview = wrap.createEl("canvas", { cls: "sc-cover-preview" });
		this.preview.width = 400; this.preview.height = 640;
		const form = wrap.createDiv({ cls: "sc-cover-form" });
		const redraw = () => this.draw();
		new Setting(form).setName("Style").addDropdown((d) => { for (const [k, t] of Object.entries(TEMPLATES)) d.addOption(k, t); d.setValue(this.o.template).onChange((x) => { this.o.template = x; redraw(); }); });
		new Setting(form).setName("Colours").addDropdown((d) => { for (const [k, p] of Object.entries(PALETTES)) d.addOption(k, p.name); d.setValue(this.o.palette).onChange((x) => { this.o.palette = x; redraw(); }); });
		const images = this.app.vault.getFiles().filter((f) => /^(png|jpe?g|webp)$/i.test(f.extension) && !f.path.includes(`/${PUBLISH}/`))
			.sort((a, b) => Number(b.path.startsWith(this.root.path)) - Number(a.path.startsWith(this.root.path)) || a.path.localeCompare(b.path));
		new Setting(form).setName("Your drawing").setDesc("An image from your vault (drag one into Obsidian first). Used by \"Your drawing\" and \"Minimal\".")
			.addDropdown((d) => {
				d.addOption("", "(none)");
				for (const f of images.slice(0, 300)) d.addOption(f.path, f.path);
				d.setValue(this.o.imagePath).onChange((x) => void (async () => { this.o.imagePath = x; this.o.image = x ? await loadImage(this.app, x) : null; redraw(); })());
			});
		new Setting(form).setName("Title").addText((t) => t.setValue(this.o.title).onChange((x) => { this.o.title = x; redraw(); }));
		new Setting(form).setName("Subtitle").addText((t) => t.setValue(this.o.subtitle).onChange((x) => { this.o.subtitle = x; redraw(); }));
		new Setting(form).setName("Author").addText((t) => t.setValue(this.o.author).onChange((x) => { this.o.author = x; redraw(); }));
		new Setting(form).setName("Tagline").setDesc("Optional line near the bottom").addText((t) => t.setValue(this.o.tagline).onChange((x) => { this.o.tagline = x; redraw(); }));
		new Setting(form)
			.addButton((b) => b.setButtonText("Shuffle").setTooltip("A different variation of the same style").onClick(() => { this.o.seed = Math.floor(Math.random() * 1e6) + 1; redraw(); }))
			.addButton((b) => b.setButtonText("Save covers").setCta().onClick(() => void (async () => {
				b.setDisabled(true).setButtonText("Saving…");
				try { await this.save(); this.close(); } catch (e) { new Notice(`Couldn't save: ${(e as Error).message}`, 10000); b.setDisabled(false).setButtonText("Save covers"); }
			})()));
		this.draw();
	}

	private draw() {
		const ctx = this.preview.getContext("2d")!;
		ctx.clearRect(0, 0, 400, 640);
		drawFront(ctx, 400, 640, this.o);
	}

	private async save() {
		const app = this.app, root = this.root, o = this.o;
		const fm = storyMeta(app, root);
		await saveStoryMeta(app, root, {
			title: o.title, subtitle: o.subtitle, author: o.author,
			cover: { template: o.template, palette: o.palette, seed: o.seed, tagline: o.tagline, image: o.imagePath },
		});
		const dir = `${root.path}/${PUBLISH}`;
		const render = async (w: number, h: number, draw: (ctx: CanvasRenderingContext2D) => void) => {
			const c = createEl("canvas"); c.width = w; c.height = h;
			draw(c.getContext("2d")!);
			return canvasPng(c);
		};
		await writeBinary(app, `${dir}/cover-ebook.png`, await render(1600, 2560, (ctx) => drawFront(ctx, 1600, 2560, o)));
		await writeBinary(app, `${dir}/cover-itch-630x500.png`, await render(1260, 1000, (ctx) => drawFront(ctx, 1260, 1000, o)));
		const made = ["e-book (1600 x 2560)", "itch.io (630 x 500, saved at 2x)"];
		const pages = Number(fm["print-pages"]);
		const trim = TRIMS[str(fm["print-trim"], "6x9")] ?? TRIMS["6x9"];
		if (pages > 0) {
			const z = wrapSize(trim.w, trim.h, pages);
			const blurb = str(fm.blurb);
			await writeBinary(app, `${dir}/cover-paperback-wrap.png`, await render(z.w, z.h, (ctx) => drawWrap(ctx, trim.w, trim.h, pages, { ...o, blurb })));
			made.push(`paperback wrap (${z.wIn.toFixed(3)} x ${z.hIn.toFixed(3)} in, spine ${z.spine.toFixed(3)} in)`);
		}
		new Notice(`Covers saved in ${root.name}/${PUBLISH}: ${made.join(", ")}.${pages > 0 ? "" : " Export the PDF once to also get the paperback wrap cover (it needs the page count)."}`, 12000);
	}

	onClose() { this.contentEl.empty(); }
}

// ---------- Marketing pack ----------

export function excerpt(app: App, chapterText: string, fileName: string, words = 2500): string {
	const c = parseChapter(chapterText, fileName);
	const out: string[] = [];
	let n = 0;
	for (const b of c.blocks) {
		if (n >= words) break;
		if (b.type === "break") out.push("* * *");
		else if (b.type === "h") out.push(`## ${b.text}`);
		else {
			const t = b.runs.map((r) => (r.b && r.i ? `***${r.text}***` : r.b ? `**${r.text}**` : r.i ? `*${r.text}*` : r.text)).join("");
			out.push(t); n += t.split(/\s+/).length;
		}
	}
	return `# ${c.title}\n\n${out.join("\n\n")}${n >= words ? "\n\n*(continued in the book)*" : ""}\n`;
}

export function marketingNote(meta: Record<string, unknown>, m: Record<string, unknown>, paletteKey: string, aiChapters: string[] = []): string {
	const p = PALETTES[paletteKey] ?? PALETTES.night;
	const list = (a: unknown) => strs(a).map((x) => `- ${x}`).join("\n");
	const title = str(meta.title, "Your book");
	const reddit = obj(m.reddit);
	return `# Marketing pack: ${title}

> [!info] Written by AI from your story notes: read and edit everything before you use it. It never invents reviews or awards, and the public copy avoids spoilers.

## Tagline
${str(m.tagline)}

## Blurb (back cover / store description)
${str(m.blurb)}

## Short description (itch.io, max ~110 characters)
${str(m.shortDescription)}

## Store page
${str(m.storePage)}

## Keywords (Amazon KDP allows 7)
${list(m.keywords)}

## Categories
${list(m.categories)}

## Tags (itch.io allows 10)
${strs(m.tags).join(", ")}

## Who it's for
${str(m.audience)}

## Launch post / devlog
${str(m.announcement)}

## Reddit post
**Title:** ${str(reddit.title)}

${str(reddit.body)}

> [!warning] Check each community's self-promotion rules before posting, and space posts out over a week or two.

## Social posts
${strs(m.social).map((s, i) => `${i + 1}. ${s}`).join("\n\n")}

## Tips for this launch
${list(m.notes)}

---

## Store page colours (match your cover)
- Background: \`${p.bg1}\`
- Second background: \`${p.bg2}\`
- Text: \`${p.ink}\`
- Links and buttons: \`${p.accent}\`

## Files to upload (all in this Publish folder)
- **Cover:** \`cover-ebook.png\` (stores, EPUB), \`cover-itch-630x500.png\` (itch.io cover image), \`cover-paperback-wrap.png\` (KDP paperback)
- **Book:** the \`.epub\` (e-readers, phones), the print \`.pdf\` (paperback interior, or a PDF edition), the \`.docx\` (KDP also accepts it)
- **Excerpt:** \`Excerpt.md\`: a free sample. Paste it into a devlog, or export it as a free PDF.

## itch.io upload checklist
1. *Create new project* → Kind: **Downloadable**, Classification: **Books**.
2. Title, the short description, the cover image, and the store page above.
3. Pricing: your price, or *No payments* / *Donate* for a first book to build readers.
4. Uploads: the EPUB and the PDF.
5. Genre and tags from this note; set the page colours under *Edit theme*.
6. **AI disclosure:** answer honestly (see below).
7. Save as draft, check the page in a private window, then publish.

## Amazon KDP checklist (e-book and paperback)
1. kdp.amazon.com → *Create* → **Kindle eBook**: title, subtitle, author, the blurb, the 7 keywords, 2-3 categories.
2. Manuscript: upload the EPUB (or DOCX). Cover: \`cover-ebook.png\`. Preview it in the online previewer.
3. **Paperback**: same details; trim size = the one you exported; interior = the print PDF; cover = \`cover-paperback-wrap.png\` ("Upload a cover you already have"). Check it in the print previewer.
4. Pricing and territories, then publish. Order a proof copy of the paperback before announcing it.

## AI disclosure: be honest
${aiChapters.length
	? `**${aiChapters.length} chapter${aiChapters.length === 1 ? " was" : "s were"} written by AI** (${aiChapters.join(", ")}). That is AI-*generated* text: declare it, even after you edit it, unless you rewrote it in your own words. The cover was drawn by code (and your own drawing), not by an image AI.`
	: "You wrote this book. Story Companion only *suggested* corrections and rewrites you chose to accept, and the cover was drawn by code (and your own drawing), not by an image AI."}
- **Amazon KDP** separates AI-*generated* content (must be disclosed) from AI-*assisted* editing of your own text. Read KDP's current content guidelines when you publish and answer for what you actually used.
- **itch.io** asks about AI-generated content when you create the page. If you accepted many AI rewrites, say so in the description (for example: "Written by me; edited with AI-assisted suggestions").
`;
}
