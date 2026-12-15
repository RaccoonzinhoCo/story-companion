import { App, Modal, Setting, TFile } from "obsidian";
import { ImportedBook, ImportChapter, formatOf, importableWords } from "./importbook";
import { readManuscript } from "./importfile";

export interface ImportRequest {
	book: ImportedBook;          // only the chapters to import, with the author's edits
	title: string; author: string;
	folder: string;
	useAi: boolean;
	fileName: string;
}

export const IMPORT_EXTENSIONS = ["pdf", "epub", "docx", "md", "txt"];

/** Rough size of the AI part, in thousands of tokens: each chapter is read once, plus a short answer. */
export const estimateK = (chapters: ImportChapter[]) =>
	Math.round(chapters.reduce((n, c) => n + c.words * 1.5 + 1500, 0) / 1000 + 12);

/** Pick a manuscript, check how it was split into chapters, fix the cuts, then import. */
export class ImportModal extends Modal {
	private book: ImportedBook | null = null;
	private fileName = "";
	private title = "";
	private author = "";
	private useAi: boolean;
	private folder: string;

	constructor(app: App, private opts: { folder: string; aiReady: boolean; preset?: TFile }, private onSubmit: (r: ImportRequest) => void) {
		super(app);
		this.folder = opts.folder;
		this.useAi = opts.aiReady;
	}

	onOpen() {
		this.modalEl.addClass("sc-dialog");
		this.contentEl.addClass("sc-modal");
		this.setTitle("Import a book you already wrote");
		if (this.opts.preset) void this.loadVault(this.opts.preset); else this.pick();
	}
	onClose() { this.contentEl.empty(); }

	private pick(error = "") {
		const el = this.contentEl;
		el.empty();
		el.createEl("p", { text: "Choose the manuscript. Story Companion cuts it into chapters, creates a story folder with your text untouched, and can build the story bible and chapter summaries so you can keep writing here." });
		el.createEl("p", { cls: "sc-muted", text: "Works with PDF, EPUB, Word (.docx), Markdown and text files. A PDF made from scanned pictures has no text to read, and a copy-protected (DRM) EPUB can't be opened." });
		if (error) el.createEl("p", { cls: "sc-error", text: error });
		const input = el.createEl("input", { attr: { type: "file", accept: IMPORT_EXTENSIONS.map((e) => "." + e).join(",") } });
		input.addEventListener("change", () => {
			const f = input.files?.[0];
			if (f) void f.arrayBuffer().then((b) => this.load(f.name, b), (e: Error) => this.pick(e.message));
		});
	}

	private async loadVault(f: TFile) { this.load(f.name, await this.app.vault.readBinary(f)); }

	private load(name: string, data: ArrayBuffer) {
		const el = this.contentEl;
		if (!formatOf(name)) { this.pick("That file type can't be imported. Use PDF, EPUB, DOCX, Markdown or text."); return; }
		el.empty();
		const status = el.createEl("p", { text: `Reading ${name}…` });
		void readManuscript(name, data, (n, total) => status.setText(`Reading ${name}: page ${n} of ${total}…`)).then((book) => {
			this.book = book; this.fileName = name;
			this.title = book.title; this.author = book.author;
			this.preview();
		}, (e: Error) => { console.warn("Story Companion: import failed", e); this.pick(e.message + "\n" + (e.stack ?? "").slice(0, 1200)); });
	}

	private preview() {
		const book = this.book;
		if (!book) return;
		const el = this.contentEl;
		el.empty();
		const used = () => book.chapters.filter((c) => !c.skip);
		el.createEl("p", { text: `${book.source}: found ${book.chapters.length} section${book.chapters.length === 1 ? "" : "s"}. Check them, rename or leave out what isn't story, and merge pieces that belong together.` });
		for (const w of book.warnings) el.createEl("p", { cls: "sc-import-warn", text: w });

		new Setting(el).setName("Title").addText((t) => t.setValue(this.title).onChange((x) => (this.title = x)));
		new Setting(el).setName("Author").setDesc("Used for export. You can change it later.").addText((t) => t.setValue(this.author).onChange((x) => (this.author = x)));

		const list = el.createDiv({ cls: "sc-import-list" });
		const summary = el.createEl("p", { cls: "sc-muted" });
		const note = el.createDiv();
		const button: { setButtonText(t: string): unknown; setDisabled(d: boolean): unknown }[] = [];
		const refresh = () => {
			const u = used();
			summary.setText(`${u.length} chapter${u.length === 1 ? "" : "s"}, ${importableWords(book).toLocaleString()} words will be imported.`);
			note.empty();
			if (this.useAi) note.createEl("p", { cls: "sc-muted", text: `The AI reads each chapter once (about ${estimateK(u).toLocaleString()}k tokens in total) and builds the summaries and the story bible. Your chapter text is never changed.` });
			for (const b of button) { b.setButtonText(`Import ${u.length} chapter${u.length === 1 ? "" : "s"}`); b.setDisabled(!u.length); }
		};
		const draw = () => {
			list.empty();
			book.chapters.forEach((c, i) => {
				const row = list.createDiv({ cls: "sc-import-row" + (c.skip ? " sc-import-skip" : "") });
				const cb = row.createEl("input", { attr: { type: "checkbox", "aria-label": "Import this section" } });
				cb.checked = !c.skip;
				cb.addEventListener("change", () => { c.skip = !cb.checked; row.toggleClass("sc-import-skip", c.skip); refresh(); });
				const t = row.createEl("input", { cls: "sc-import-title", attr: { type: "text", value: c.title } });
				t.addEventListener("input", () => (c.title = t.value));
				row.createSpan({ cls: "sc-muted sc-import-words", text: `${c.words.toLocaleString()} w` });
				if (i > 0) {
					const m = row.createEl("button", { text: "↑ Merge", attr: { title: "Join this section to the one above it" } });
					m.addEventListener("click", () => {
						const prev = book.chapters[i - 1];
						prev.paragraphs.push(...c.paragraphs);
						prev.words += c.words;
						prev.skip = prev.skip && c.skip;
						book.chapters.splice(i, 1);
						draw(); refresh();
					});
				}
				if (c.note) row.createDiv({ cls: "sc-muted sc-import-note", text: c.note });
			});
		};
		draw();

		new Setting(el).setName("Create in folder").setDesc("The story gets its own folder inside this one. Empty = vault root.")
			.addText((t) => t.setValue(this.folder).onChange((x) => (this.folder = x.trim().replace(/^\/+|\/+$/g, ""))));
		new Setting(el).setName("Build the story bible and summaries with the AI")
			.setDesc(this.opts.aiReady ? "Characters, places, timeline, a short summary of every chapter and the open questions. Needs your DeepSeek key and takes a few minutes. You can also do this later." : "Add your DeepSeek API key in settings to turn this on. You can build the bible later.")
			.addToggle((t) => { t.setValue(this.useAi).setDisabled(!this.opts.aiReady).onChange((x) => { this.useAi = x; refresh(); }); });
		const s = new Setting(el);
		s.addButton((b) => { button.push(b); b.setCta().onClick(() => {
			const chapters = used();
			if (!chapters.length) return;
			this.close();
			this.onSubmit({ book: { ...book, chapters }, title: this.title.trim(), author: this.author.trim(), folder: this.folder, useAi: this.useAi && this.opts.aiReady, fileName: this.fileName });
		}); });
		s.addButton((b) => b.setButtonText("Choose another file").onClick(() => this.pick()));
		refresh();
	}
}
