import { Annotation, EditorState, StateEffect, StateField, Extension } from "@codemirror/state";
import { Decoration, EditorView, ViewPlugin, ViewUpdate, showTooltip, Tooltip } from "@codemirror/view";
import { editorInfoField, TFile } from "obsidian";
import { Block, PlacedIssue, hash, proseBlocks } from "./text";

export interface LiveIssue extends PlacedIssue { id: string; key: string; }

/** What the live checker needs from the plugin. */
export interface LiveHost {
	enabledFor(file: TFile | null): boolean;
	delayMs(): number;
	/** Check one paragraph; returns issues with offsets relative to the paragraph. */
	checkParagraph(file: TFile | null, text: string): Promise<PlacedIssue[]>;
	cached(text: string): PlacedIssue[] | undefined;
	isIgnored(key: string): boolean;
	ignore(key: string): void;
	onIssuesChanged(view: EditorView): void;
	setBusy(n: number): void;
}

const TYPE_LABEL: Record<string, string> = {
	spelling: "Spelling", grammar: "Grammar", punctuation: "Punctuation", dialogue: "Dialogue", style: "Could be clearer",
};

export const issueKey = (i: { quote: string; suggestion: string }) => hash(i.quote + "\u0000" + i.suggestion);

// ---------- state ----------

interface LiveState { issues: LiveIssue[]; active: string | null; }

export const setIssuesIn = StateEffect.define<{ from: number; to: number; issues: LiveIssue[] }>();
export const removeIssue = StateEffect.define<string>();
export const setActive = StateEffect.define<string | null>();
export const clearIssues = StateEffect.define<null>();
/** Marks edits made by applying a suggestion. */
export const appliedFix = Annotation.define<boolean>();

let nextId = 1;

export const issueField = StateField.define<LiveState>({
	create: () => ({ issues: [], active: null }),
	update(v, tr) {
		let { issues, active } = v;
		if (tr.docChanged) {
			const kept: LiveIssue[] = [];
			for (const i of issues) {
				let touched = false;
				tr.changes.iterChangedRanges((fromA, toA) => {
					if (fromA < i.to && toA > i.from) touched = true;            // edit overlaps the issue
				});
				if (touched) continue;
				const from = tr.changes.mapPos(i.from, 1), to = tr.changes.mapPos(i.to, -1);
				if (to > from) kept.push({ ...i, from, to });
			}
			issues = kept;
		}
		for (const e of tr.effects) {
			if (e.is(setIssuesIn)) {
				const { from, to } = e.value;
				issues = issues.filter((i) => i.to <= from || i.from >= to).concat(e.value.issues).sort((a, b) => a.from - b.from);
			} else if (e.is(removeIssue)) issues = issues.filter((i) => i.id !== e.value);
			else if (e.is(setActive)) active = e.value;
			else if (e.is(clearIssues)) { issues = []; active = null; }
		}
		if (active && !issues.some((i) => i.id === active)) active = null;
		return issues === v.issues && active === v.active ? v : { issues, active };
	},
	provide: (f) => [
		EditorView.decorations.from(f, (s) => Decoration.set(
			s.issues.map((i) => Decoration.mark({
				class: `sc-issue sc-${i.type}${s.active === i.id ? " sc-active" : ""}`,
				attributes: { "data-sc-id": i.id },
			}).range(i.from, i.to)), true)),
		showTooltip.compute([f], (state): Tooltip | null => {
			const s = state.field(f);
			const issue = s.issues.find((i) => i.id === s.active);
			return issue ? { pos: issue.from, end: issue.to, above: false, create: (view) => ({ dom: card(view, issue) }) } : null;
		}),
	],
});

export function issuesOf(state: EditorState): LiveIssue[] {
	return state.field(issueField, false)?.issues ?? [];
}

export function applyIssue(view: EditorView, id: string): void {
	const issue = issuesOf(view.state).find((i) => i.id === id);
	if (!issue) return;
	view.dispatch({
		changes: { from: issue.from, to: issue.to, insert: issue.suggestion },
		effects: removeIssue.of(id),
		annotations: appliedFix.of(true),
	});
}

// ---------- suggestion card ----------

let hostRef: LiveHost | null = null;

function card(view: EditorView, issue: LiveIssue): HTMLElement {
	const dom = createDiv({ cls: "sc-card" });
	dom.createDiv({ cls: `sc-card-type sc-${issue.type}`, text: TYPE_LABEL[issue.type] ?? issue.type });
	const change = dom.createDiv({ cls: "sc-card-change" });
	change.createSpan({ cls: "sc-old", text: issue.quote });
	change.createSpan({ cls: "sc-arrow", text: " → " });
	change.createSpan({ cls: "sc-new", text: issue.suggestion || "(remove)" });
	if (issue.reason) dom.createDiv({ cls: "sc-card-reason", text: issue.reason });
	const row = dom.createDiv({ cls: "sc-card-buttons" });
	const btn = (text: string, cls: string, fn: () => void) => {
		const b = row.createEl("button", { text, cls });
		b.addEventListener("mousedown", (e) => e.preventDefault());   // keep the editor's selection
		b.addEventListener("click", (e) => { e.preventDefault(); fn(); view.focus(); });
	};
	btn("Apply", "mod-cta", () => applyIssue(view, issue.id));
	btn("Ignore", "", () => { hostRef?.ignore(issue.key); view.dispatch({ effects: removeIssue.of(issue.id) }); });
	btn("Close", "", () => view.dispatch({ effects: setActive.of(null) }));
	return dom;
}

// ---------- the checker ----------

class Checker {
	private dirty: { from: number; to: number }[] = [];
	private pending: { from: number; text: string }[] = [];
	private timer: number | null = null;
	private running = 0;

	constructor(private view: EditorView, private host: LiveHost) {
		// show cached results for this note right away (free: no request)
		window.setTimeout(() => this.applyCached(), 50);
	}

	private file(): TFile | null {
		return this.view.state.field(editorInfoField, false)?.file ?? null;
	}

	update(u: ViewUpdate) {
		if (u.docChanged) {
			this.dirty = this.dirty.map((d) => ({ from: u.changes.mapPos(d.from, -1), to: u.changes.mapPos(d.to, 1) }));
			this.pending = this.pending.map((p) => ({ ...p, from: u.changes.mapPos(p.from, -1) }));
			if (!u.transactions.some((t) => t.annotation(appliedFix))) {
				u.changes.iterChangedRanges((_fa, _ta, fromB, toB) => this.dirty.push({ from: fromB, to: toB }));
				this.schedule();
			}
		}
		if (u.startState.field(issueField, false) !== u.state.field(issueField, false)) this.host.onIssuesChanged(this.view);
	}

	schedule() {
		if (this.timer !== null) window.clearTimeout(this.timer);
		this.timer = window.setTimeout(() => { this.timer = null; void this.run(); }, this.host.delayMs());
	}

	/** Mark every paragraph for checking (the "check whole note" command). */
	checkAll() {
		this.dirty = [{ from: 0, to: this.view.state.doc.length }];
		void this.run();
	}

	private applyCached() {
		if (!this.host.enabledFor(this.file())) return;
		const effects = [];
		for (const b of proseBlocks(this.view.state.doc.toString())) {
			const hit = this.host.cached(b.text);
			if (hit) effects.push(setIssuesIn.of({ from: b.from, to: b.to, issues: this.toLive(b, hit) }));
		}
		if (effects.length) this.view.dispatch({ effects });
	}

	private toLive(b: Block, issues: PlacedIssue[]): LiveIssue[] {
		return issues
			.map((i) => ({ ...i, from: b.from + i.from, to: b.from + i.to, id: String(nextId++), key: issueKey(i) }))
			.filter((i) => !this.host.isIgnored(i.key));
	}

	private async run() {
		const file = this.file();
		if (!this.host.enabledFor(file) || !this.dirty.length) { this.dirty = []; return; }
		const blocks = proseBlocks(this.view.state.doc.toString());
		const todo = blocks.filter((b) => this.dirty.some((d) => d.from <= b.to && d.to >= b.from));
		this.dirty = [];
		for (const b of todo) {
			if (this.pending.some((p) => p.text === b.text)) continue;
			const cached = this.host.cached(b.text);
			if (cached) { this.place(b, cached); continue; }
			if (b.text.trim().length < 20) continue;     // a short line ("Run!") rarely has an error: not worth a request
			const p = { from: b.from, text: b.text };
			this.pending.push(p);
			this.running++;
			this.host.setBusy(this.running);
			this.host.checkParagraph(file, b.text)
				.then((issues) => {
					// the paragraph may have moved (edits above it); only apply if its text is unchanged
					const cur = this.view.state.doc.sliceString(p.from, p.from + p.text.length);
					if (cur === p.text) this.place({ from: p.from, to: p.from + p.text.length, text: p.text }, issues);
				})
				.catch(() => { /* errors are reported by the host */ })
				.finally(() => {
					this.pending = this.pending.filter((x) => x !== p);
					this.running--;
					this.host.setBusy(this.running);
				});
		}
	}

	private place(b: Block, issues: PlacedIssue[]) {
		this.view.dispatch({ effects: setIssuesIn.of({ from: b.from, to: b.to, issues: this.toLive(b, issues) }) });
	}

	destroy() { if (this.timer !== null) window.clearTimeout(this.timer); }
}

export const checkerPlugin = ViewPlugin.define((view) => new Checker(view, hostRef!));

export function liveExtension(host: LiveHost): Extension {
	hostRef = host;
	return [
		issueField,
		checkerPlugin,
		EditorView.domEventHandlers({
			click(e, view) {
				const t = (e.target as HTMLElement).closest?.<HTMLElement>("[data-sc-id]");
				const id = t?.getAttribute("data-sc-id") ?? null;
				const cur = view.state.field(issueField).active;
				if (id !== cur) view.dispatch({ effects: setActive.of(id) });
				return false;
			},
			keydown(e, view) {
				if (e.key === "Escape" && view.state.field(issueField).active) {
					view.dispatch({ effects: setActive.of(null) });
					return true;
				}
				return false;
			},
		}),
	];
}

export function checkerOf(view: EditorView): Checker | null {
	return view.plugin(checkerPlugin);
}
