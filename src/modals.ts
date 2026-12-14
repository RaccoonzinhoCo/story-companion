import { App, Modal, Setting } from "obsidian";

export interface NewStoryInput { idea: string; title: string; chapters: string; notes: string; folder: string; }

export class NewStoryModal extends Modal {
	private v: NewStoryInput = { idea: "", title: "", chapters: "", notes: "", folder: "" };
	constructor(app: App, defaultFolder: string, private onSubmit: (v: NewStoryInput) => void) {
		super(app);
		this.v.folder = defaultFolder;
	}

	onOpen() {
		const { contentEl: el } = this;
		this.setTitle("Plan a new story");
		this.modalEl.addClass("sc-dialog");
		el.addClass("sc-modal");
		el.createEl("p", { cls: "sc-muted", text: "Tell the story in your own words, as short or long as you like: who it's about, what happens, how it ends if you know. Everything you write stays canon; the AI fills the gaps and makes a story bible and a chapter plan you can change." });
		const ta = el.createEl("textarea", { cls: "sc-idea", attr: { rows: "10", placeholder: "A girl loses her parents in a tragic accident and is sent to live with an aunt she has never met, in a town by the sea..." } });
		ta.addEventListener("input", () => (this.v.idea = ta.value));
		new Setting(el).setName("Title").setDesc("Optional. Leave empty for a working title.")
			.addText((t) => t.onChange((x) => (this.v.title = x)));
		new Setting(el).setName("Number of chapters").setDesc("Optional. Leave empty to let the story decide.")
			.addText((t) => { t.inputEl.type = "number"; t.onChange((x) => (this.v.chapters = x)); });
		new Setting(el).setName("Anything else").setDesc("Optional: genre, audience, tone, books it should feel like...")
			.addText((t) => t.onChange((x) => (this.v.notes = x)));
		new Setting(el).setName("Create in folder").setDesc("The story gets its own folder inside this one. Empty = vault root.")
			.addText((t) => t.setValue(this.v.folder).onChange((x) => (this.v.folder = x.trim().replace(/^\/+|\/+$/g, ""))));
		new Setting(el).addButton((b) => b.setButtonText("Plan my story").setCta().onClick(() => {
			if (this.v.idea.trim().length < 20) { ta.focus(); ta.addClass("sc-invalid"); return; }
			this.close();
			this.onSubmit(this.v);
		}));
		window.setTimeout(() => ta.focus(), 50);
	}
	onClose() { this.contentEl.empty(); }
}

const PRESETS = [
	"What could happen next?",
	"How could this chapter end more strongly?",
	"Ideas for a twist that fits the story so far",
	"How can I make the antagonist more interesting?",
	"Ideas for a subplot",
	"How can I show this character's feelings without saying them?",
];

export class BrainstormModal extends Modal {
	constructor(app: App, private onSubmit: (request: string) => void) { super(app); }
	onOpen() {
		const { contentEl: el } = this;
		this.setTitle("Ideas");
		el.addClass("sc-modal");
		const ta = el.createEl("textarea", { cls: "sc-idea", attr: { rows: "4", placeholder: "What do you need ideas for?" } });
		const chips = el.createDiv({ cls: "sc-chips" });
		for (const p of PRESETS) {
			const c = chips.createEl("button", { text: p, cls: "sc-chip" });
			c.addEventListener("click", () => { ta.value = p; ta.focus(); });
		}
		new Setting(el).addButton((b) => b.setButtonText("Get ideas").setCta().onClick(() => {
			const r = ta.value.trim() || PRESETS[0];
			this.close();
			this.onSubmit(r);
		}));
		window.setTimeout(() => ta.focus(), 50);
	}
	onClose() { this.contentEl.empty(); }
}
