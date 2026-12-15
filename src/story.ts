import { App, TFile, TFolder, normalizePath } from "obsidian";
import { arr, cut, obj, objs, planCallout, proseOnly, safeFileName, str as text } from "./text";

// A story is a folder that contains a "Story Bible" folder:
//   <Story>/Story.md                     overview, questions, ideas
//   <Story>/Story Bible/Characters/*.md  one note per character
//   <Story>/Story Bible/Places/*.md      one note per place
//   <Story>/Story Bible/World.md, Timeline.md, Outline.md
//   <Story>/Chapters/01 Title.md         chapters, with a collapsed "> [!plan]" callout and a "summary" property

export const BIBLE = "Story Bible";
export const CHAPTERS = "Chapters";

export function storyRoot(app: App, file: TFile | null): TFolder | null {
	let f = file?.parent ?? null;
	while (f) {
		if (f.children.some((c) => c instanceof TFolder && c.name === BIBLE)) return f;
		f = f.parent;
	}
	return null;
}

function mdFilesUnder(folder: TFolder | null): TFile[] {
	const out: TFile[] = [];
	const walk = (f: TFolder) => {
		for (const c of f.children) {
			if (c instanceof TFolder) walk(c);
			else if (c instanceof TFile && c.extension === "md") out.push(c);
		}
	};
	if (folder) walk(folder);
	return out;
}

function child(app: App, root: TFolder, path: string): TFolder | null {
	const f = app.vault.getAbstractFileByPath(normalizePath(`${root.path}/${path}`));
	return f instanceof TFolder ? f : null;
}

const byName = (a: TFile, b: TFile) => a.path.localeCompare(b.path, undefined, { numeric: true });

export function chapterFiles(app: App, root: TFolder): TFile[] {
	return mdFilesUnder(child(app, root, CHAPTERS)).sort(byName);
}

/** Names of characters and places (note names in the bible), so they aren't flagged as misspellings. */
export function bibleNames(app: App, root: TFolder): string[] {
	return ["Characters", "Places"].flatMap((d) => mdFilesUnder(child(app, root, `${BIBLE}/${d}`)).map((f) => f.basename));
}

export interface StoryContext {
	overview: string;
	bible: string;
	names: string[];
	earlier: string;   // summaries of earlier chapters
	plan: string;      // this chapter's plan
	later: string;     // the plans of the next chapters: what must NOT happen in this one yet
}

/** A chapter's plan from the Outline note, for chapters whose own note has no plan box (it was removed, or the story was imported). */
async function outlinePlan(app: App, root: TFolder, chapter: TFile): Promise<string> {
	const f = app.vault.getAbstractFileByPath(normalizePath(`${root.path}/${BIBLE}/Outline.md`));
	if (!(f instanceof TFile)) return "";
	const lines = (await app.vault.cachedRead(f)).split("\n");
	const start = lines.findIndex((l) => l.startsWith("## ") && l.includes(`[[${chapter.basename}`));
	if (start < 0) return "";
	let end = start + 1;
	while (end < lines.length && !lines[end].startsWith("## ")) end++;
	return lines.slice(start + 1, end).join("\n").trim();
}

export async function storyContext(app: App, root: TFolder, chapter: TFile | null, chapterText = "", withLater = false): Promise<StoryContext> {
	const read = (f: TFile) => app.vault.cachedRead(f);
	const ov = app.vault.getAbstractFileByPath(normalizePath(`${root.path}/Story.md`));
	const overview = ov instanceof TFile ? await read(ov) : "";
	const parts: string[] = [];
	for (const f of mdFilesUnder(child(app, root, BIBLE)).sort(byName)) {
		if (f.basename === "Outline") continue; // the outline repeats the chapter plans
		parts.push(`### ${f.path.slice(root.path.length + BIBLE.length + 2).replace(/\.md$/, "")}\n${(await read(f)).trim()}`);
	}
	const earlier: string[] = [];
	for (const f of chapterFiles(app, root)) {
		if (chapter && f.path === chapter.path) break;
		const sum = text(obj(app.metadataCache.getFileCache(f)?.frontmatter).summary);
		earlier.push(`${f.basename}: ${sum || "(no summary yet: run \"Finish chapter\" on it)"}`);
	}
	let later = "";
	if (chapter && withLater) {
		const all = chapterFiles(app, root);
		const at = all.findIndex((f) => f.path === chapter.path);
		const next: string[] = [];
		for (const f of all.slice(at + 1, at + 5)) {
			const raw = await read(f);
			const plan = planCallout(raw) || await outlinePlan(app, root, f) || text(obj(app.metadataCache.getFileCache(f)?.frontmatter).summary);
			if (plan.trim()) next.push(`${f.basename}: ${cut(plan.trim(), 1200)}`);
		}
		later = next.join("\n\n");
	}
	return {
		overview: cut(overview, 8000),
		bible: cut(parts.join("\n\n"), 60000),
		names: bibleNames(app, root),
		earlier: cut(earlier.join("\n"), 30000),
		later,
		plan: chapterText ? (planCallout(chapterText) || (chapter ? await outlinePlan(app, root, chapter) : "")) : "",
	};
}

export function contextBlock(c: StoryContext): string {
	return [
		c.overview && `STORY OVERVIEW:\n${c.overview}`,
		c.bible && `STORY BIBLE:\n${c.bible}`,
		c.earlier && `EARLIER CHAPTERS (summaries):\n${c.earlier}`,
		c.plan && `THIS CHAPTER'S PLAN:\n${c.plan}`,
		c.later && `LATER CHAPTERS (what happens in each of them belongs THERE: none of these events may happen in this chapter, and nothing from this chapter's plan may be left for them):\n${c.later}`,
	].filter(Boolean).join("\n\n");
}

export { proseOnly };

// ---------- writing notes ----------

async function ensureFolder(app: App, path: string): Promise<void> {
	const p = normalizePath(path);
	if (!app.vault.getAbstractFileByPath(p)) await app.vault.createFolder(p);
}

async function createUnique(app: App, folder: string, name: string, content: string): Promise<TFile> {
	let n = 1;
	let path = normalizePath(`${folder}/${safeFileName(name)}.md`);
	while (app.vault.getAbstractFileByPath(path)) path = normalizePath(`${folder}/${safeFileName(name)} ${++n}.md`);
	return app.vault.create(path, content);
}

const list = (a: unknown): string[] => arr(a).map((x) => text(x)).filter(Boolean);
const str = (x: unknown): string => text(x).trim();
const yamlStr = (s: string) => JSON.stringify(s);

/** Create a note unless one with that name exists already (a second run of the bible builder must not duplicate). */
async function createIfMissing(app: App, folder: string, name: string, content: string): Promise<void> {
	if (!app.vault.getAbstractFileByPath(normalizePath(`${folder}/${safeFileName(name)}.md`))) await createUnique(app, folder, name, content);
}

/** The character, place, world and timeline notes of a bible, from the plan JSON the AI returns. Never overwrites. */
async function writeBibleNotes(app: App, rootPath: string, plan: Record<string, unknown>): Promise<void> {
	// characters
	for (const c of objs(plan.characters)) {
		const name = str(c.name);
		if (!name) continue;
		const rel = list(c.relationships);
		await createIfMissing(app, `${rootPath}/${BIBLE}/Characters`, name, [
			"---", `role: ${yamlStr(str(c.role))}`, `age: ${yamlStr(str(c.age))}`, "---",
			`# ${name}`, "",
			c.appearance && `**Appearance:** ${str(c.appearance)}`,
			c.personality && `**Personality:** ${str(c.personality)}`,
			c.voice && `**How they speak:** ${str(c.voice)}`,
			c.wants && `**Wants:** ${str(c.wants)}`,
			c.fears && `**Fears:** ${str(c.fears)}`,
			c.arc && `**Arc:** ${str(c.arc)}`,
			rel.length ? `\n## Relationships\n${rel.map((r) => `- ${r}`).join("\n")}` : "",
			"", "## From the chapters", "",
		].filter((l) => l !== undefined && l !== false && l !== null).join("\n"));
	}
	for (const p of objs(plan.places)) {
		const name = str(p.name);
		if (!name) continue;
		await createIfMissing(app, `${rootPath}/${BIBLE}/Places`, name, `# ${name}\n\n${str(p.description)}\n\n## From the chapters\n`);
	}
	await createIfMissing(app, `${rootPath}/${BIBLE}`, "World", `# World and setting\n\n${list(plan.world).map((w) => `- ${w}`).join("\n")}\n\n## From the chapters\n`);
	await createIfMissing(app, `${rootPath}/${BIBLE}`, "Timeline", `# Timeline\n\n${objs(plan.timeline).map((t) => `- **${str(t.when)}**: ${str(t.event)}`).join("\n")}\n\n## From the chapters\n`);
}

/** Write a planned story (the AI's plan JSON: title, logline, characters, places, chapters...) into a new folder.
 *  Returns the Story.md note. Never overwrites existing notes. */
export async function writeStory(app: App, parent: string, plan: Record<string, unknown>, authorIdea: string): Promise<TFile> {
	const title = str(plan.title) || "Untitled story";
	let rootPath = normalizePath(`${parent ? parent + "/" : ""}${safeFileName(title)}`);
	let n = 1;
	while (app.vault.getAbstractFileByPath(rootPath)) rootPath = normalizePath(`${parent ? parent + "/" : ""}${safeFileName(title)} ${++n}`);
	await ensureFolder(app, rootPath);
	for (const d of [BIBLE, `${BIBLE}/Characters`, `${BIBLE}/Places`, CHAPTERS]) await ensureFolder(app, `${rootPath}/${d}`);

	const chapters = objs(plan.chapters).map((c, i) => ({
		title: str(c.title), summary: str(c.summary), events: list(c.events), pov: str(c.pov), purpose: str(c.purpose), number: Number(c.number) || i + 1,
	}));
	const pad = String(chapters.length).length < 2 ? 2 : String(chapters.length).length;
	const chapterName = (c: { number: number; title?: string }) => `${String(c.number).padStart(pad, "0")} ${safeFileName(str(c.title) || `Chapter ${c.number}`)}`;

	await writeBibleNotes(app, rootPath, plan);
	await createUnique(app, `${rootPath}/${BIBLE}`, "Outline", `# Outline\n\n${chapters.map((c) =>
		`## [[${chapterName(c)}|Chapter ${c.number}: ${str(c.title)}]]\n${str(c.summary)}\n${list(c.events).map((e) => `- ${e}`).join("\n")}`).join("\n\n")}\n`);

	for (const c of chapters) {
		const callout = [
			`> [!plan]- Chapter plan`,
			`> ${str(c.summary)}`,
			...(list(c.events).length ? [">", ...list(c.events).map((e) => `> - ${e}`)] : []),
			...(c.pov ? [">", `> **Point of view:** ${str(c.pov)}`] : []),
			...(c.purpose ? [`> **Why it matters:** ${str(c.purpose)}`] : []),
		].join("\n");
		await createUnique(app, `${rootPath}/${CHAPTERS}`, chapterName(c),
			`---\nchapter: ${c.number}\nstatus: planned\n---\n# ${str(c.title) || `Chapter ${c.number}`}\n\n${callout}\n\n`);
	}

	const ideas = arr(plan.ideas).map((i) => typeof i === "string" ? i : `**${str(obj(i).title)}**: ${str(obj(i).idea)}`);
	return createUnique(app, rootPath, "Story", [
		"---", `title: ${yamlStr(title)}`, `genre: ${yamlStr(str(plan.genre))}`, `audience: ${yamlStr(str(plan.audience))}`, "---",
		`# ${title}`, "",
		plan.logline ? `*${str(plan.logline)}*\n` : "",
		`**Tone:** ${str(plan.tone)}  `,
		`**Point of view:** ${str(plan.pov)}  `,
		`**Themes:** ${list(plan.themes).join(", ")}`, "",
		"## Premise", str(plan.premise), "",
		"## Chapters", chapters.map((c) => `${c.number}. [[${chapterName(c)}|${str(c.title)}]]`).join("\n"), "",
		"## Questions to decide", list(plan.questions).map((q) => `- [ ] ${q}`).join("\n"), "",
		"## Ideas", ideas.map((i) => `- ${i}`).join("\n"), "",
		"## My original idea", "> " + authorIdea.trim().replace(/\n/g, "\n> "), "",
	].join("\n"));
}

/** Add a fact to the bible under "## From the chapters". Creates the character/place note if it's new. */
export async function addFact(app: App, root: TFolder, fact: { subject: string; kind: string; fact: string }, chapter: TFile): Promise<string> {
	const line = `- ${fact.fact.trim()} ([[${chapter.basename}]])`;
	let target: TFile | null = null;
	const kind = fact.kind === "place" ? "Places" : fact.kind === "character" ? "Characters" : null;
	if (kind) {
		const folder = `${root.path}/${BIBLE}/${kind}`;
		await ensureFolder(app, folder);
		const wanted = safeFileName(fact.subject).toLowerCase();
		target = mdFilesUnder(child(app, root, `${BIBLE}/${kind}`)).find((f) => f.basename.toLowerCase() === wanted) ?? null;
		if (!target) target = await createUnique(app, folder, fact.subject, `# ${fact.subject.trim()}\n\n## From the chapters\n`);
	} else {
		const name = fact.kind === "timeline" ? "Timeline" : "World";
		const p = normalizePath(`${root.path}/${BIBLE}/${name}.md`);
		const f = app.vault.getAbstractFileByPath(p);
		target = f instanceof TFile ? f : await app.vault.create(p, `# ${name}\n\n## From the chapters\n`);
	}
	await app.vault.process(target, (text) => {
		if (text.includes(line)) return text;
		if (/^## From the chapters\s*$/m.test(text)) {
			// append at the end of that section
			const lines = text.split("\n");
			let i = lines.findIndex((l) => /^## From the chapters\s*$/.test(l)) + 1;
			while (i < lines.length && !/^#{1,2} /.test(lines[i])) i++;
			while (i > 0 && lines[i - 1].trim() === "") i--;
			lines.splice(i, 0, line);
			return lines.join("\n");
		}
		return text.replace(/\s*$/, "") + `\n\n## From the chapters\n${line}\n`;
	});
	return target.basename;
}

/** Append a line under a "## <heading>" in Story.md (adds the heading if missing). */
export async function appendToStory(app: App, root: TFolder, heading: string, line: string): Promise<void> {
	const p = normalizePath(`${root.path}/Story.md`);
	const f = app.vault.getAbstractFileByPath(p);
	if (!(f instanceof TFile)) { await app.vault.create(p, `## ${heading}\n${line}\n`); return; }
	await app.vault.process(f, (text) => {
		const lines = text.split("\n");
		let i = lines.findIndex((l) => l.trim() === `## ${heading}`);
		if (i === -1) return text.replace(/\s*$/, "") + `\n\n## ${heading}\n${line}\n`;
		i++;
		while (i < lines.length && !/^#{1,2} /.test(lines[i])) i++;
		while (i > 0 && lines[i - 1].trim() === "") i--;
		lines.splice(i, 0, line);
		return lines.join("\n");
	});
}

// ---------- importing an existing manuscript ----------

export interface ImportedChapterIn { title: string; paragraphs: string[]; }
export interface ImportedMeta { title: string; author: string; language: string; source: string; fileName: string; }
export interface ImportedStory { root: TFolder; story: TFile; files: TFile[]; }

const chapterNote = (n: number, title: string, paragraphs: string[]) =>
	`---\nchapter: ${n}\nstatus: written\nimported: true\n---\n# ${title}\n\n${paragraphs.join("\n\n")}\n`;

function importedStoryText(meta: ImportedMeta, names: { n: number; name: string; title: string }[], plan: Record<string, unknown> | null): string {
	const title = meta.title.trim() || "Untitled story";
	const p = plan ?? {};
	const ideas = arr(p.ideas).map((i) => typeof i === "string" ? i : `**${str(obj(i).title)}**: ${str(obj(i).idea)}`).filter((x) => x.trim() && x !== "****: ");
	return [
		"---", `title: ${yamlStr(title)}`, `author: ${yamlStr(meta.author.trim())}`, `genre: ${yamlStr(str(p.genre))}`, `audience: ${yamlStr(str(p.audience))}`,
		...(meta.language ? [`language: ${yamlStr(meta.language)}`] : []), "---",
		`# ${title}`, "",
		p.logline ? `*${str(p.logline)}*\n` : "",
		...(plan ? [`**Tone:** ${str(p.tone)}  `, `**Point of view:** ${str(p.pov)}  `, `**Themes:** ${list(p.themes).join(", ")}`, ""] : []),
		"## Premise", plan ? str(p.premise) : "(The story bible has not been built yet: run \"Build the story bible from the chapters\".)", "",
		"## Chapters", names.map((c) => `${c.n}. [[${c.name}|${c.title}]]`).join("\n"), "",
		"## Questions to decide", list(p.questions).map((q) => `- [ ] ${q}`).join("\n"), "",
		"## Ideas", ideas.map((i) => `- ${i}`).join("\n"), "",
		"## About this import", `Imported from ${meta.fileName} (${meta.source}) on ${new Date().toISOString().slice(0, 10)}. The chapters are your own text, untouched.`, "",
	].join("\n");
}

/** Make a story folder from an imported manuscript: chapter notes with the author's own text, and a basic Story.md. */
export async function createImportedStory(app: App, parent: string, meta: ImportedMeta, chapters: ImportedChapterIn[]): Promise<ImportedStory> {
	const title = meta.title.trim() || "Untitled story";
	let rootPath = normalizePath(`${parent ? parent + "/" : ""}${safeFileName(title)}`);
	let n = 1;
	while (app.vault.getAbstractFileByPath(rootPath)) rootPath = normalizePath(`${parent ? parent + "/" : ""}${safeFileName(title)} ${++n}`);
	await ensureFolder(app, rootPath);
	for (const d of [BIBLE, `${BIBLE}/Characters`, `${BIBLE}/Places`, CHAPTERS]) await ensureFolder(app, `${rootPath}/${d}`);
	const pad = Math.max(2, String(chapters.length).length);
	const files: TFile[] = [], names: { n: number; name: string; title: string }[] = [];
	for (let i = 0; i < chapters.length; i++) {
		const c = chapters[i];
		const t = c.title.trim() || `Chapter ${i + 1}`;
		const f = await createUnique(app, `${rootPath}/${CHAPTERS}`, `${String(i + 1).padStart(pad, "0")} ${safeFileName(t)}`, chapterNote(i + 1, t, c.paragraphs));
		files.push(f); names.push({ n: i + 1, name: f.basename, title: t });
	}
	const story = await createUnique(app, rootPath, "Story", importedStoryText(meta, names, null));
	const root = app.vault.getAbstractFileByPath(rootPath);
	if (!(root instanceof TFolder)) throw new Error("Couldn't create the story folder.");
	return { root, story, files };
}

/** Fill the bible from the AI's reconstruction (never overwrites notes that exist). Story.md is rewritten only when `story` is given. */
export async function writeReconstruction(app: App, root: TFolder, story: TFile | null, meta: ImportedMeta, plan: Record<string, unknown>,
	summaries: { name: string; title: string; summary: string; events: string[] }[]): Promise<void> {
	await writeBibleNotes(app, root.path, plan);
	if (!app.vault.getAbstractFileByPath(normalizePath(`${root.path}/${BIBLE}/Outline.md`)))
		await createUnique(app, `${root.path}/${BIBLE}`, "Outline", `# Outline\n\n${summaries.map((c, i) =>
			`## [[${c.name}|Chapter ${i + 1}: ${c.title}]]\n${c.summary}\n${c.events.map((e) => `- ${e}`).join("\n")}`).join("\n\n")}\n`);
	if (story) await app.vault.process(story, () => importedStoryText(meta, summaries.map((c, i) => ({ n: i + 1, name: c.name, title: c.title })), plan));
}
