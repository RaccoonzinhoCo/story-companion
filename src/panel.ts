import { ItemView, MarkdownView, Notice, TFile, WorkspaceLeaf, setIcon } from "obsidian";
import type { EditorView } from "@codemirror/view";
import type StoryCompanion from "./main";
import { LiveIssue, applyIssue, issuesOf, removeIssue, setActive } from "./live";
import { findQuote } from "./text";
import type { ChangeItem } from "./changes";
import type { BookChecks } from "./bookcheck";

export const PANEL_VIEW = "story-companion-panel";

/** A result shown in the panel. Each kind is rendered differently. */
export type PanelResult =
	| { kind: "loading"; title: string }
	| { kind: "error"; title: string; message: string }
	| { kind: "improve"; file: TFile; original: string; from: number; feedback: string; options: { label: string; text: string; why: string }[] }
	| { kind: "review"; file: TFile; summary: string; strengths: string[]; notes: { area: string; note: string }[]; passages: { quote: string; problem: string; suggestion: string }[] }
	| { kind: "continuity"; file: TFile; issues: { quote: string; problem: string; source: string; suggestion: string }[] }
	| { kind: "finish"; file: TFile; summary: string; conflicts: string[]; facts: { subject: string; kind: string; fact: string; isNew: boolean; added?: string }[] }
	| { kind: "changes"; rootPath: string; instruction: string; title?: string; notes?: { area: string; note: string }[]; items: ChangeItem[]; failed: string[]; stamp: string; stopped: boolean }
	| { kind: "bookcheck"; rootPath: string; checks: BookChecks; chapters: number }
	| { kind: "ideas"; file: TFile | null; request: string; ideas: { title: string; idea: string; why: string }[] };

const LABEL: Record<string, string> = { spelling: "Spelling", grammar: "Grammar", punctuation: "Punctuation", dialogue: "Dialogue", style: "Style" };

export class CompanionPanel extends ItemView {
	result: PanelResult | null = null;
	private liveBox!: HTMLElement;
	private resultBox!: HTMLElement;

	constructor(leaf: WorkspaceLeaf, private plugin: StoryCompanion) { super(leaf); }
	getViewType() { return PANEL_VIEW; }
	getDisplayText() { return "Story Companion"; }
	getIcon() { return "feather"; }

	async onOpen() {
		const root = this.contentEl;
		root.empty();
		root.addClass("sc-panel");
		const actions = root.createDiv({ cls: "sc-actions" });
		const act = (icon: string, label: string, cmd: string) => {
			const b = actions.createEl("button", { cls: "sc-action", attr: { "aria-label": label } });
			setIcon(b.createSpan(), icon);
			b.createSpan({ text: label });
			b.addEventListener("click", () => { (this.app as unknown as { commands: { executeCommandById(id: string): boolean } }).commands.executeCommandById(`story-companion:${cmd}`); });
		};
		act("wand-2", "Improve passage", "improve-passage");
		act("book-open-check", "Review chapter", "review-chapter");
		act("link", "Check continuity", "check-continuity");
		act("check-circle", "Finish chapter", "finish-chapter");
		act("scan-search", "Review whole book", "review-book");
		act("list-checks", "Free book checks", "book-checks");
		act("pencil-line", "Ask AI to change", "change-story");
		act("message-circle-question", "Answer questions", "answer-questions");
		act("file-down", "Import a book", "import-book");
		act("lightbulb", "Ideas", "brainstorm");
		act("spell-check", "Check whole note", "check-whole-note");
		act("image", "Design a cover", "design-cover");
		act("book-down", "Export book", "export-book");
		act("megaphone", "Marketing pack", "marketing-pack");
		act("help-circle", "Tutorial", "open-tutorial");
		this.resultBox = root.createDiv({ cls: "sc-result" });
		this.liveBox = root.createDiv({ cls: "sc-live" });
		this.renderResult();
		this.renderLive();
		const foot = root.createDiv({ cls: "sc-support" });
		const k = foot.createEl("button", { cls: "sc-kofi", text: "Support me on Ko-fi" });
		setIcon(k.createSpan({ cls: "sc-kofi-icon" }), "coffee");
		k.prepend(k.querySelector(".sc-kofi-icon")!);
		k.addEventListener("click", () => window.open("https://ko-fi.com/raccoonzinho"));
	}

	show(result: PanelResult | null) { this.result = result; this.renderResult(); }

	// ---------- live suggestions of the active note ----------

	private activeEditor(): { view: EditorView; file: TFile } | null {
		const mv = this.plugin.lastMarkdownView();
		const cm = mv ? editorView(mv) : undefined;
		return cm && mv?.file ? { view: cm, file: mv.file } : null;
	}

	renderLive() {
		if (!this.liveBox) return;
		const box = this.liveBox;
		box.empty();
		const ed = this.activeEditor();
		const issues: LiveIssue[] = ed ? issuesOf(ed.view.state) : [];
		const head = box.createDiv({ cls: "sc-section-title" });
		head.setText(`Suggestions as you write${issues.length ? ` (${issues.length})` : ""}`);
		if (!this.plugin.settings.liveCheck) { box.createDiv({ cls: "sc-muted", text: "Turned off in settings." }); return; }
		if (!issues.length) { box.createDiv({ cls: "sc-muted", text: "Nothing to fix in what's been checked so far." }); return; }
		for (const i of issues) {
			const item = box.createDiv({ cls: "sc-item" });
			item.createSpan({ cls: `sc-badge sc-${i.type}`, text: LABEL[i.type] ?? i.type });
			const ch = item.createDiv({ cls: "sc-change" });
			ch.createSpan({ cls: "sc-old", text: i.quote });
			ch.createSpan({ text: " → " });
			ch.createSpan({ cls: "sc-new", text: i.suggestion });
			if (i.reason) item.createDiv({ cls: "sc-reason", text: i.reason });
			const row = item.createDiv({ cls: "sc-buttons" });
			this.button(row, "Apply", true, () => applyIssue(ed!.view, i.id));
			this.button(row, "Show", false, () => {
				ed!.view.dispatch({ selection: { anchor: i.from }, scrollIntoView: true, effects: setActive.of(i.id) });
				ed!.view.focus();
			});
			this.button(row, "Ignore", false, () => { this.plugin.ignore(i.key); ed!.view.dispatch({ effects: removeIssue.of(i.id) }); });
		}
	}

	// ---------- action results ----------

	private renderResult() {
		if (!this.resultBox) return;
		const box = this.resultBox;
		box.empty();
		const r = this.result;
		if (!r) {
			box.createDiv({ cls: "sc-muted", text: "Select a passage and choose \"Improve passage\", or run any action above on the open chapter." });
			return;
		}
		const title = (t: string) => {
			const h = box.createDiv({ cls: "sc-section-title" });
			h.setText(t);
			const x = h.createEl("button", { cls: "sc-close clickable-icon", attr: { "aria-label": "Close" } });
			setIcon(x, "x");
			x.addEventListener("click", () => this.show(null));
		};
		switch (r.kind) {
			case "loading":
				title(r.title);
				box.createDiv({ cls: "sc-loading", text: "Thinking…" });
				break;
			case "error":
				title(r.title);
				box.createDiv({ cls: "sc-error", text: r.message });
				break;
			case "improve": {
				title("Improve passage");
				box.createDiv({ cls: "sc-feedback", text: r.feedback });
				for (const o of r.options) {
					const item = box.createDiv({ cls: "sc-item" });
					item.createDiv({ cls: "sc-label", text: o.label });
					item.createDiv({ cls: "sc-rewrite", text: o.text });
					if (o.why) item.createDiv({ cls: "sc-reason", text: o.why });
					const row = item.createDiv({ cls: "sc-buttons" });
					this.button(row, "Use this", true, async () => {
						if (await this.replace(r.file, r.original, o.text, r.from)) this.show({ ...r, options: [] , feedback: "Applied. Undo with Ctrl/Cmd+Z if you change your mind." });
					});
					this.button(row, "Copy", false, async () => { await navigator.clipboard.writeText(o.text); new Notice("Copied"); });
				}
				break;
			}
			case "review": {
				title(`Review: ${r.file.basename}`);
				if (r.summary) box.createDiv({ cls: "sc-feedback", text: r.summary });
				if (r.strengths.length) {
					box.createDiv({ cls: "sc-sub", text: "What works" });
					const ul = box.createEl("ul", { cls: "sc-list" });
					r.strengths.forEach((s) => ul.createEl("li", { text: s }));
				}
				if (r.notes.length) {
					box.createDiv({ cls: "sc-sub", text: "Notes" });
					for (const n of r.notes) {
						const item = box.createDiv({ cls: "sc-item" });
						item.createSpan({ cls: "sc-badge", text: n.area });
						item.createDiv({ text: n.note });
					}
				}
				if (r.passages.length) box.createDiv({ cls: "sc-sub", text: "Passages to rework" });
				for (const p of r.passages) this.quoteItem(box, r.file, p.quote, p.problem, p.suggestion);
				this.askButton(box);
				break;
			}
			case "continuity": {
				title(`Continuity: ${r.file.basename}`);
				if (!r.issues.length) box.createDiv({ cls: "sc-feedback", text: "No contradictions found with the bible or earlier chapters." });
				for (const i of r.issues) this.quoteItem(box, r.file, i.quote, `${i.problem}${i.source ? ` (${i.source})` : ""}`, i.suggestion);
				if (r.issues.length) this.askButton(box);
				break;
			}
			case "finish": {
				title(`Finished: ${r.file.basename}`);
				box.createDiv({ cls: "sc-sub", text: "Summary (saved in the chapter's properties)" });
				box.createDiv({ cls: "sc-feedback", text: r.summary });
				if (r.conflicts.length) {
					box.createDiv({ cls: "sc-sub", text: "Possible mistakes (not added to the bible)" });
					for (const c of r.conflicts) box.createDiv({ cls: "sc-item sc-warn", text: c });
					box.createDiv({ cls: "sc-muted", text: "Fix them in the chapter, or update the bible yourself if the chapter is right. \"Check continuity\" shows where they are." });
				}
				if (r.facts.length) {
					const sub = box.createDiv({ cls: "sc-sub", text: "New facts for the story bible" });
					const all = sub.createEl("button", { text: "Add all", cls: "sc-inline" });
					all.addEventListener("click", () => void (async () => {
						for (const f of r.facts) if (!f.added) f.added = await this.plugin.addFact(r.file, f);
						this.renderResult();
					})());
				} else box.createDiv({ cls: "sc-muted", text: "No new facts to add to the bible." });
				for (const f of r.facts) {
					const item = box.createDiv({ cls: "sc-item" });
					item.createSpan({ cls: "sc-badge", text: f.isNew ? `${f.subject} (new)` : f.subject });
					item.createDiv({ text: f.fact });
					const row = item.createDiv({ cls: "sc-buttons" });
					if (f.added) row.createSpan({ cls: "sc-muted", text: `Added to ${f.added}` });
					else this.button(row, "Add to bible", true, async () => { f.added = await this.plugin.addFact(r.file, f); this.renderResult(); });
				}
				break;
			}
			case "changes":
				this.renderChanges(box, r, title);
				break;
			case "bookcheck":
				this.renderBookCheck(box, r, title);
				break;
			case "ideas": {
				title("Ideas");
				if (r.request) box.createDiv({ cls: "sc-muted", text: r.request });
				for (const i of r.ideas) {
					const item = box.createDiv({ cls: "sc-item" });
					item.createDiv({ cls: "sc-label", text: i.title });
					item.createDiv({ text: i.idea });
					if (i.why) item.createDiv({ cls: "sc-reason", text: i.why });
					const row = item.createDiv({ cls: "sc-buttons" });
					this.button(row, "Save to Story ideas", false, async () => {
						if (await this.plugin.saveIdea(r.file, `**${i.title}**: ${i.idea}`)) new Notice("Saved under \"Ideas\" in Story.md");
					});
				}
				break;
			}
		}
	}

	private renderBookCheck(box: HTMLElement, r: Extract<PanelResult, { kind: "bookcheck" }>, title: (t: string) => void) {
		const c = r.checks;
		title("Book checks (free)");
		box.createDiv({ cls: "sc-muted", text: `${r.chapters} written chapters, ${c.words.toLocaleString()} words. Counted on this device: nothing was sent to the AI.` });
		box.createDiv({ cls: "sc-sub", text: `Leftover notes in the text (${c.notes.length})` });
		if (!c.notes.length) box.createDiv({ cls: "sc-muted", text: "None found." });
		for (const n of c.notes) {
			const item = box.createDiv({ cls: "sc-item sc-warn" });
			item.createSpan({ cls: "sc-badge", text: `${n.chapter}: ${n.why}` });
			item.createDiv({ cls: "sc-quote", text: n.full });
			const row = item.createDiv({ cls: "sc-buttons" });
			this.button(row, "Remove it", true, async () => {
				if (await this.plugin.removeStray(r.rootPath, n.path, n.full)) { item.addClass("sc-done"); row.empty(); row.createSpan({ cls: "sc-muted", text: "Removed (the original is in Backups)" }); }
				else new Notice("Couldn't find that text anymore.");
			});
			const f = this.app.vault.getAbstractFileByPath(n.path);
			if (f instanceof TFile) this.button(row, "Show", false, () => this.reveal(f, n.full.slice(0, 80)));
		}
		box.createDiv({ cls: "sc-sub", text: `Chapter titles used twice (${c.duplicateTitles.length})` });
		if (!c.duplicateTitles.length) box.createDiv({ cls: "sc-muted", text: "Every title is different." });
		for (const d of c.duplicateTitles) box.createDiv({ cls: "sc-item", text: `"${d.title}": ${d.names.join(", ")}` });
		if (c.duplicateTitles.length) {
			const row = box.createDiv({ cls: "sc-buttons" });
			this.button(row, "Suggest new titles", true, async () => { await this.plugin.suggestTitles(r.rootPath); });
		}
		box.createDiv({ cls: "sc-sub", text: `Phrases the book leans on (${c.repeats.length})` });
		if (!c.repeats.length) box.createDiv({ cls: "sc-muted", text: "No phrase is repeated unusually often." });
		for (const p of c.repeats) {
			const item = box.createDiv({ cls: "sc-item" });
			item.createSpan({ cls: "sc-badge", text: `×${p.count} in ${p.chapters} chapters` });
			item.createDiv({ cls: "sc-rewrite", text: `"${p.phrase}"` });
		}
		if (c.openers.length) {
			box.createDiv({ cls: "sc-sub", text: "Sentences starting the same way" });
			for (const p of c.openers) box.createDiv({ cls: "sc-item", text: `"${p.phrase} …" ×${p.count} in ${p.chapters} chapters` });
		}
		if (c.repeats.length) {
			const row = box.createDiv({ cls: "sc-buttons" });
			this.button(row, "Ask the AI to vary these…", true, () => {
				this.plugin.changeDialog(`These phrases are used too often in the book: ${c.repeats.slice(0, 12).map((p) => `"${p.phrase}" (${p.count} times)`).join("; ")}. Where a chapter uses one of them, rewrite most occurrences with different wording or cut the repeated reflection, keeping the meaning, the voice and the facts. Keep at most one or two uses of each in the whole book.`, "chapters");
			});
		}
	}

	private askButton(box: HTMLElement) {
		const row = box.createDiv({ cls: "sc-buttons" });
		this.button(row, "Ask the AI to apply these…", true, () => { this.plugin.changeDialog("Apply the suggestions from the review."); });
	}

	private renderChanges(box: HTMLElement, r: Extract<PanelResult, { kind: "changes" }>, title: (t: string) => void) {
		const open = r.items.filter((i) => !i.state && !i.manual);
		title(r.title ?? `Proposed changes (${r.items.length})`);
		box.createDiv({ cls: "sc-muted", text: r.instruction.length > 220 ? r.instruction.slice(0, 220) + "…" : r.instruction });
		if (r.notes?.length) {
			box.createDiv({ cls: "sc-sub", text: "The book as a whole" });
			for (const n of r.notes) {
				const item = box.createDiv({ cls: "sc-item" });
				item.createSpan({ cls: "sc-badge", text: n.area });
				item.createDiv({ text: n.note });
			}
			if (r.items.length) box.createDiv({ cls: "sc-sub", text: `Passages (${r.items.length})` });
		}
		if (r.stopped) box.createDiv({ cls: "sc-muted", text: "You stopped the search early: only the notes looked at so far are included." });
		if (!r.items.length) box.createDiv({ cls: "sc-feedback", text: "The AI found nothing to change for this request." });
		const applyMany = async (list: ChangeItem[]) => {
			const res = await this.plugin.applyChangeItems(r.rootPath, list, r.stamp);
			new Notice(`${res.done} applied.${res.overlap ? ` ${res.overlap} skipped because they overlap another change.` : ""}${res.missing ? ` ${res.missing} couldn't be found anymore.` : ""} Originals saved in "Backups/${r.stamp}".`);
			this.renderResult();
		};
		if (open.length) {
			const row = box.createDiv({ cls: "sc-buttons" });
			this.button(row, `Apply all (${open.length})`, true, () => applyMany(open));
			this.button(row, "Dismiss", false, () => this.show(null));
		}
		let lastPath = "";
		for (const i of r.items) {
			if (i.path !== lastPath) {
				lastPath = i.path;
				const per = r.items.filter((x) => x.path === i.path && !x.state && !x.manual);
				const sub = box.createDiv({ cls: "sc-sub", text: i.name });
				if (per.length > 1) {
					const b = sub.createEl("button", { text: `Apply ${per.length} here`, cls: "sc-inline" });
					b.addEventListener("click", () => void applyMany(per).catch((e: unknown) => new Notice(`Story Companion: ${(e as Error).message}`)));
				}
			}
			const item = box.createDiv({ cls: i.state ? "sc-item sc-done" : "sc-item" });
			if (i.kind) item.createSpan({ cls: "sc-badge", text: ({ bible: "Doesn't match the bible", plan: "Plan", misplaced: "Belongs to another chapter", writing: "Writing", note: "Leftover note", title: "New title" } as Record<string, string>)[i.kind] ?? i.kind });
			item.createDiv({ cls: "sc-quote", text: i.quote });
			if (i.manual) {
				if (i.reason) item.createDiv({ text: i.reason });
				item.createDiv({ cls: "sc-reason", text: "You decide which version is right. Let the AI fix the chapter, or keep the chapter and update the bible." });
			} else {
				item.createDiv({ cls: "sc-sub-small", text: "Becomes" });
				item.createDiv({ cls: "sc-rewrite", text: i.replacement || "(deleted)" });
				if (i.reason) item.createDiv({ cls: "sc-reason", text: i.reason });
			}
			const row = item.createDiv({ cls: "sc-buttons" });
			if (i.state) row.createSpan({ cls: "sc-muted", text: i.state === "applied" ? "Applied" : i.state === "overlap" ? "Not applied: it overlaps another change here. Review again to get it afresh" : "Couldn't find this passage anymore" });
			else {
				if (!i.manual) this.button(row, "Apply", true, () => applyMany([i]));
				else {
					const busy = (b: HTMLButtonElement, txt: string) => { b.disabled = true; b.setText(txt); };
					const fixChapter = row.createEl("button", { text: "Fix the chapter", cls: "mod-cta" });
					fixChapter.addEventListener("click", () => { busy(fixChapter, "Thinking…"); void this.plugin.fixInChapter(r.rootPath, i).then(() => this.renderResult(), (e: unknown) => { new Notice(`Story Companion: ${(e as Error).message}`); fixChapter.disabled = false; fixChapter.setText("Fix the chapter"); }); });
					const fixBible = row.createEl("button", { text: "Update the bible" });
					fixBible.addEventListener("click", () => { busy(fixBible, "Thinking…"); void this.plugin.fixInBible(r.rootPath, i).then((made) => {
						if (!made.length) { new Notice("The bible already agrees, or the AI found nothing to change there."); fixBible.disabled = false; fixBible.setText("Update the bible"); return; }
						r.items.splice(r.items.indexOf(i), 1);
						r.items.push(...made);
						new Notice(`${made.length} bible change${made.length === 1 ? "" : "s"} added at the end of the list.`);
						this.renderResult();
					}, (e: unknown) => { new Notice(`Story Companion: ${(e as Error).message}`); fixBible.disabled = false; fixBible.setText("Update the bible"); }); });
				}
				const f = this.app.vault.getAbstractFileByPath(i.path);
				if (f instanceof TFile) this.button(row, "Show", false, () => this.reveal(f, i.quote));
				this.button(row, "Skip", false, () => { this.plugin.logReviewed(i.path, i.quote); r.items.splice(r.items.indexOf(i), 1); this.renderResult(); });
			}
		}
		if (r.failed.length) {
			box.createDiv({ cls: "sc-sub", text: "Notes that couldn't be checked" });
			for (const f of r.failed) box.createDiv({ cls: "sc-muted", text: f });
		}
	}

	private quoteItem(box: HTMLElement, file: TFile, quote: string, problem: string, suggestion: string) {
		const item = box.createDiv({ cls: "sc-item" });
		item.createDiv({ cls: "sc-quote", text: quote });
		item.createDiv({ text: problem });
		if (suggestion) {
			item.createDiv({ cls: "sc-sub-small", text: "Suggestion" });
			item.createDiv({ cls: "sc-rewrite", text: suggestion });
		}
		const row = item.createDiv({ cls: "sc-buttons" });
		if (suggestion) this.button(row, "Apply", true, async () => {
			if (await this.replace(file, quote, suggestion)) { item.addClass("sc-done"); row.empty(); row.createSpan({ cls: "sc-muted", text: "Applied" }); }
		});
		this.button(row, "Show", false, () => this.reveal(file, quote));
	}

	private button(row: HTMLElement, text: string, cta: boolean, fn: () => void | Promise<void>) {
		const b = row.createEl("button", { text, cls: cta ? "mod-cta" : "" });
		b.addEventListener("click", () => {
			Promise.resolve(fn()).catch((e: unknown) => new Notice(`Story Companion: ${(e as Error).message}`));
		});
	}

	private async editorFor(file: TFile): Promise<EditorView | null> {
		let leaf = this.app.workspace.getLeavesOfType("markdown").find((l) => (l.view as MarkdownView).file?.path === file.path);
		if (!leaf) { leaf = this.app.workspace.getLeaf(false); await leaf.openFile(file); }
		const mv = leaf.view as MarkdownView;
		if (mv.getMode() !== "source") await leaf.setViewState({ ...leaf.getViewState(), state: { ...leaf.getViewState().state, mode: "source" } });
		return editorView(leaf.view as MarkdownView) ?? null;
	}

	private async reveal(file: TFile, quote: string) {
		const cm = await this.editorFor(file);
		if (!cm) return;
		const r = findQuote(cm.state.doc.toString(), quote);
		if (!r) { new Notice("Couldn't find that passage anymore. It may have been edited."); return; }
		cm.dispatch({ selection: { anchor: r[0], head: r[1] }, scrollIntoView: true });
		cm.focus();
	}

	/** Replace `quote` with `text` in the file's open editor (so it can be undone). */
	private async replace(file: TFile, quote: string, text: string, hint = 0): Promise<boolean> {
		const cm = await this.editorFor(file);
		if (!cm) return false;
		const r = findQuote(cm.state.doc.toString(), quote, hint);
		if (!r) { new Notice("Couldn't find that passage anymore. It may have been edited."); return false; }
		cm.dispatch({ changes: { from: r[0], to: r[1], insert: text }, selection: { anchor: r[0], head: r[0] + text.length }, scrollIntoView: true });
		return true;
	}
}

/** The CodeMirror view behind a Markdown editor (Obsidian doesn't type it publicly). */
export function editorView(mv: MarkdownView): EditorView | undefined {
	return (mv.editor as unknown as { cm?: EditorView }).cm;
}
