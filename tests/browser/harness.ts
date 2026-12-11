import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { liveExtension, issuesOf, applyIssue } from "../../src/live";
import { placeIssues } from "../../src/text";

// Obsidian adds these helpers to every element; the harness needs them too.
const P = HTMLElement.prototype as any;
P.createEl = function (tag: string, o: any = {}) { const e = document.createElement(tag); if (o.cls) e.className = o.cls; if (o.text) e.textContent = o.text; this.appendChild(e); return e; };
P.createDiv = function (o: any = {}) { return this.createEl("div", o); };
P.createSpan = function (o: any = {}) { return this.createEl("span", o); };

const w = window as any;
w.calls = [];
w.ignored = [];
const fakeReply: Record<string, any[]> = {
	"Their going too the market.": [{ type: "grammar", quote: "Their going", suggestion: "They're going", reason: "\"They're\" means \"they are\"." },
		{ type: "spelling", quote: "too", suggestion: "to", reason: "\"To\" shows direction." }],
};
const host = {
	enabledFor: () => true,
	delayMs: () => 300,
	cached: () => undefined,
	isIgnored: (k: string) => w.ignored.includes(k),
	ignore: (k: string) => w.ignored.push(k),
	onIssuesChanged: () => {},
	setBusy: () => {},
	checkParagraph: async (_f: any, text: string) => {
		w.calls.push(text);
		await new Promise((r) => setTimeout(r, 400));          // network delay; the user may keep typing meanwhile
		return placeIssues(text, fakeReply[text.trim()] ?? []);
	},
};
w.view = new EditorView({
	state: EditorState.create({ doc: "# Chapter\n\nIntro line.\n\n", extensions: [liveExtension(host as any)] }),
	parent: document.getElementById("ed")!,
});
w.issues = () => issuesOf(w.view.state).map((i: any) => [w.view.state.doc.sliceString(i.from, i.to), i.type]);
w.applyFirst = () => applyIssue(w.view, issuesOf(w.view.state)[0].id);
