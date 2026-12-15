import { App, Modal, Notice, Setting, TFile, TFolder, normalizePath } from "obsidian";
import { findQuote, proseOnly } from "./text";
import { BIBLE, chapterFiles } from "./story";

// "Tell the AI what to change": the author types an instruction, the AI proposes exact text replacements
// in the chapters / story bible, and the author reviews them (or lets them be applied right away; a backup is kept).

export type Scope = "chapter" | "chapters" | "planning" | "bible" | "all";

export interface ChangeItem {
	path: string;
	name: string;
	quote: string;
	replacement: string;
	reason: string;
	state?: "applied" | "missing" | "overlap";
	kind?: string;        // a book review's label: bible, plan, misplaced, writing
	manual?: boolean;     // no replacement: the author must decide (Show only)
}

export interface ChangeRequest { instruction: string; scope: Scope; auto: boolean; useSuggestions: boolean; }

export const BACKUPS = "Backups";

export function mdUnder(folder: TFolder | null): TFile[] {
	const out: TFile[] = [];
	const walk = (f: TFolder) => { for (const c of f.children) { if (c instanceof TFolder) walk(c); else if (c instanceof TFile && c.extension === "md") out.push(c); } };
	if (folder) walk(folder);
	return out.sort((a, b) => a.path.localeCompare(b.path, undefined, { numeric: true }));
}

/** The notes a request is about. */
export async function filesForScope(app: App, root: TFolder, scope: Scope, current: TFile | null): Promise<TFile[]> {
	const bibleDir = app.vault.getAbstractFileByPath(normalizePath(`${root.path}/${BIBLE}`));
	const story = app.vault.getAbstractFileByPath(normalizePath(`${root.path}/Story.md`));
	const bible = [...(story instanceof TFile ? [story] : []), ...mdUnder(bibleDir instanceof TFolder ? bibleDir : null)];
	const chapters = chapterFiles(app, root);
	switch (scope) {
		case "chapter": return current ? [current] : [];
		case "chapters": return chapters;
		case "bible": return bible;
		case "planning": {
			const unwritten: TFile[] = [];
			for (const f of chapters) if (!proseOnly(await app.vault.cachedRead(f)).trim()) unwritten.push(f);
			return [...bible, ...unwritten];
		}
		default: return [...bible, ...chapters];
	}
}

async function ensureFolders(app: App, path: string) {
	let cur = "";
	for (const part of normalizePath(path).split("/")) {
		cur = cur ? `${cur}/${part}` : part;
		if (!app.vault.getAbstractFileByPath(cur)) await app.vault.createFolder(cur);
	}
}

/** Apply changes to the notes, saving the original of each note once under "<story>/Backups/<stamp>/". */
export async function applyChanges(app: App, root: TFolder, items: ChangeItem[], stamp: string): Promise<{ done: number; missing: number; overlap: number }> {
	let done = 0, missing = 0, overlap = 0;
	const byPath = new Map<string, ChangeItem[]>();
	for (const i of items) if (i.state !== "applied" && !i.manual) byPath.set(i.path, [...(byPath.get(i.path) ?? []), i]);
	for (const [path, list] of byPath) {
		const file = app.vault.getAbstractFileByPath(path);
		if (!(file instanceof TFile)) { list.forEach((i) => (i.state = "missing")); missing += list.length; continue; }
		const backup = normalizePath(`${root.path}/${BACKUPS}/${stamp}/${path.startsWith(root.path + "/") ? path.slice(root.path.length + 1) : path}`);
		if (!app.vault.getAbstractFileByPath(backup)) {
			await ensureFolders(app, backup.slice(0, backup.lastIndexOf("/")));
			await app.vault.create(backup, await app.vault.read(file));
		}
		await app.vault.process(file, (text) => {
			// find every passage in the text as it is NOW, drop the ones that overlap another change, then
			// apply from the end so earlier positions don't move (changing a sentence must not lose a change to its paragraph)
			const placed: { i: ChangeItem; from: number; to: number }[] = [];
			for (const i of list) {
				const r = findQuote(text, i.quote);
				if (!r) { i.state = "missing"; missing++; continue; }
				placed.push({ i, from: r[0], to: r[1] });
			}
			placed.sort((a, b) => a.from - b.from || (b.to - b.from) - (a.to - a.from));
			const keep: typeof placed = [];
			for (const p of placed) {
				const last = keep[keep.length - 1];
				if (last && p.from < last.to) { p.i.state = "overlap"; overlap++; continue; }
				keep.push(p);
			}
			for (const p of keep.reverse()) {
				text = text.slice(0, p.from) + p.i.replacement + text.slice(p.to);
				p.i.state = "applied"; done++;
			}
			return text;
		});
	}
	return { done, missing, overlap };
}

export const stamp = () => new Date().toISOString().slice(0, 16).replace(/[T:]/g, "-");

const CHIPS = [
	"Make the whole story take place at night",
	"Rename a character everywhere",
	"Make the dialogue sound more natural",
	"Cut the description a little",
	"Change the point of view",
];

export class ChangeModal extends Modal {
	constructor(app: App, private opts: { hasChapter: boolean; suggestionsLabel: string | null; preset?: string; presetScope?: Scope },
		private onSubmit: (r: ChangeRequest) => void) { super(app); }

	onOpen() {
		const { contentEl: el } = this;
		this.modalEl.addClass("sc-dialog");
		this.setTitle("Ask the AI to change the story");
		el.addClass("sc-modal");
		el.createEl("p", { cls: "sc-muted", text: "Say what should change, in your own words. The AI proposes exact edits, note by note, and you decide which to keep. Nothing is changed until you apply it, and every applied note is backed up first." });
		const ta = el.createEl("textarea", { cls: "sc-idea", attr: { rows: "5", placeholder: "For example: Kael is a woman, not a man. Update the bible and every chapter." } });
		ta.value = this.opts.preset ?? "";
		const chips = el.createDiv({ cls: "sc-chips" });
		for (const c of CHIPS) chips.createEl("button", { text: c, cls: "sc-chip" }).addEventListener("click", () => { ta.value = c; ta.focus(); });
		const v: ChangeRequest = { instruction: "", scope: this.opts.presetScope ?? (this.opts.hasChapter ? "chapter" : "all"), auto: false, useSuggestions: !!this.opts.suggestionsLabel };
		new Setting(el).setName("What to change").addDropdown((d) => {
			if (this.opts.hasChapter) d.addOption("chapter", "This chapter");
			d.addOption("chapters", "All chapters (the whole book)");
			d.addOption("planning", "Story bible and plan (chapters not written yet)");
			d.addOption("bible", "Story bible only");
			d.addOption("all", "Everything: bible and all chapters");
			d.setValue(v.scope).onChange((x) => (v.scope = x as Scope));
		});
		if (this.opts.suggestionsLabel) {
			new Setting(el).setName("Use the suggestions in the panel").setDesc(this.opts.suggestionsLabel)
				.addToggle((t) => t.setValue(true).onChange((x) => (v.useSuggestions = x)));
		}
		new Setting(el).setName("Apply right away").setDesc("Off: you review each change first (recommended). On: all changes are applied at once; originals are saved in the Backups folder.")
			.addToggle((t) => t.onChange((x) => (v.auto = x)));
		new Setting(el).addButton((b) => b.setButtonText("Find the changes").setCta().onClick(() => {
			v.instruction = ta.value.trim();
			if (!v.instruction && !(this.opts.suggestionsLabel && v.useSuggestions)) { ta.focus(); ta.addClass("sc-invalid"); return; }
			this.close();
			this.onSubmit(v);
		}));
		window.setTimeout(() => ta.focus(), 50);
	}
	onClose() { this.contentEl.empty(); }
}

export interface Question { text: string; answer: string; }

/** Answer the "Questions to decide" of Story.md. */
export class QuestionsModal extends Modal {
	constructor(app: App, private questions: Question[], private suggest: (q: string) => Promise<string[]>,
		private onSave: (answered: Question[], update: boolean) => void) { super(app); }

	onOpen() {
		const { contentEl: el } = this;
		this.modalEl.addClass("sc-dialog");
		this.setTitle("Questions to decide");
		el.addClass("sc-modal");
		el.createEl("p", { cls: "sc-muted", text: "Answer any you've decided and leave the rest. Your answers are written next to the questions in Story.md, so every check and chapter draft knows them. Not sure? \"Suggest answers\" gives a few options to pick from or rewrite." });
		let update = true;
		for (const q of this.questions) {
			const box = el.createDiv({ cls: "sc-question" });
			box.createDiv({ cls: "sc-label", text: q.text });
			const ta = box.createEl("textarea", { cls: "sc-idea", attr: { rows: "2", placeholder: "Your answer" } });
			ta.addEventListener("input", () => (q.answer = ta.value));
			const chips = box.createDiv({ cls: "sc-chips" });
			const btn = box.createEl("button", { text: "Suggest answers", cls: "sc-inline" });
			btn.addEventListener("click", () => void (async () => {
				btn.disabled = true; btn.setText("Thinking…");
				try {
					chips.empty();
					for (const o of await this.suggest(q.text)) chips.createEl("button", { text: o, cls: "sc-chip" }).addEventListener("click", () => { ta.value = o; q.answer = o; });
					btn.setText("Suggest others");
				} catch (e) { new Notice(`Story Companion: ${(e as Error).message}`); btn.setText("Suggest answers"); }
				btn.disabled = false;
			})());
		}
		new Setting(el).setName("Update the bible and plan to match").setDesc("Afterwards the AI proposes edits to the bible and the chapters not written yet. You review them.")
			.addToggle((t) => t.setValue(true).onChange((x) => (update = x)));
		new Setting(el).addButton((b) => b.setButtonText("Save answers").setCta().onClick(() => {
			const answered = this.questions.filter((q) => q.answer.trim());
			if (!answered.length) { this.close(); return; }
			this.close();
			this.onSave(answered, update);
		}));
	}
	onClose() { this.contentEl.empty(); }
}

export interface ReviewOptions { wording: boolean; again: boolean; }

/** Before a whole-book review: what it will do and roughly what it costs, with the two options that change the cost. */
export class ReviewModal extends Modal {
	constructor(app: App, private info: { chapters: number; unchanged: number; tokensK: number }, private onStart: (o: ReviewOptions) => void) { super(app); }
	onOpen() {
		const { contentEl: el } = this;
		this.modalEl.addClass("sc-dialog");
		this.setTitle("Review the whole book");
		el.addClass("sc-modal");
		const o: ReviewOptions = { wording: false, again: false };
		el.createEl("p", { text: `${this.info.chapters} written chapter${this.info.chapters === 1 ? "" : "s"} will be read against the story bible, the plan and the earlier ones. Free checks (repeated phrases, repeated titles, leftover notes) run too.` });
		el.createEl("p", { cls: "sc-muted", text: `About ${this.info.tokensK.toLocaleString()}k tokens go to DeepSeek, most of it your story bible, which is billed at the much cheaper cached rate after the first request. ${this.info.unchanged ? `${this.info.unchanged} chapter${this.info.unchanged === 1 ? " is" : "s are"} unchanged since the last review and ${this.info.unchanged === 1 ? "is" : "are"} skipped (free).` : ""}` });
		new Setting(el).setName("Also suggest better wording").setDesc("Off (cheapest, recommended): only contradictions with the bible and the plan, and real mistakes. On: also rewrites for style, which cost more and never run out.")
			.addToggle((t) => t.onChange((x) => (o.wording = x)));
		if (this.info.unchanged) new Setting(el).setName("Review unchanged chapters again").setDesc("Off: chapters you haven't edited since the last review are skipped.")
			.addToggle((t) => t.onChange((x) => (o.again = x)));
		new Setting(el).addButton((b) => b.setButtonText("Start the review").setCta().onClick(() => { this.close(); this.onStart(o); }))
			.addButton((b) => b.setButtonText("Cancel").onClick(() => this.close()));
	}
	onClose() { this.contentEl.empty(); }
}

/** A plain yes/no with a short explanation. */
export class ConfirmModal extends Modal {
	private answered = false;
	constructor(app: App, private title: string, private body: string, private yes: string, private onYes: () => void, private onNo: () => void = () => undefined) { super(app); }
	onOpen() {
		this.setTitle(this.title);
		this.contentEl.addClass("sc-modal");
		this.contentEl.createEl("p", { text: this.body });
		new Setting(this.contentEl).addButton((b) => b.setButtonText(this.yes).setCta().onClick(() => { this.answered = true; this.close(); this.onYes(); }))
			.addButton((b) => b.setButtonText("Cancel").onClick(() => this.close()));
	}
	onClose() { this.contentEl.empty(); if (!this.answered) this.onNo(); }
}
