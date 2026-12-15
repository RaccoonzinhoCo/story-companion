// The tutorial note, created in the vault the first time (and with the "Open the tutorial" command).

export const TUTORIAL_NAME = "Story Companion - Tutorial.md";

export const TUTORIAL = `# Story Companion: how to use it

> [!tip] The idea
> **You write your book. Story Companion helps.** It plans with you, checks your writing as you go, keeps your story consistent, and gets the finished book ready to publish. It suggests; you decide. It never changes your chapters on its own: it edits only when you ask, and it backs up first (section 8). If you ask, it can also draft empty chapters for you (section 9).

Everything below works on Windows, Mac, Linux, Android and iPhone.

---

## 1. Set it up (2 minutes)

1. Get an API key at **platform.deepseek.com** (sign up, add a little credit, then *API keys → Create*).
2. In Obsidian: **Settings → Story Companion → DeepSeek API key**, paste it.
3. Open the **companion panel**: click the feather icon in the left ribbon. All the buttons live there.

> [!info] What it costs
> You pay DeepSeek directly, per use, and it is cheap: checking a paragraph costs a tiny fraction of a cent, and a full chapter review costs a cent or two. The plugin counts your usage in its settings (including how much was served from DeepSeek's cheaper cache), and your exact bill is on platform.deepseek.com.

---

## 2. Plan your story

Open the command palette (**Ctrl/Cmd + P**) and run **Story Companion: Plan a new story from an idea**.

Write your story in your own words, short or long. For example: *"A twelve-year-old girl loses her parents in an accident and goes to live with an aunt she has never met, in a fishing town..."* Add the number of chapters if you know it.

You get a new folder:

| Note | What's in it |
|---|---|
| **Story** | Premise, chapters, questions for you to decide, ideas, and your original idea |
| **Story Bible / Characters** | One note per character: looks, personality, how they speak, what they want and fear, their arc |
| **Story Bible / Places** | One note per place |
| **Story Bible / World, Timeline, Outline** | Rules that must stay consistent, the order of events, the whole plan |
| **Chapters** | One note per chapter, with its plan in a collapsed **Chapter plan** box at the top |

> [!note] It's your story
> Everything you wrote stays as you wrote it. The AI only fills the gaps, so change anything you like: rename people, delete chapters, rewrite the plan. The plugin always reads the current notes.

Already writing? You don't need the planner. Any folder becomes a story folder as soon as it contains a folder called **Story Bible**.

Already wrote a book somewhere else (Word, Google Docs, a PDF, an e-book)? You can bring it in:

1. Command palette → **Import a book I already wrote**. (Or right-click a PDF, EPUB or DOCX in your vault → **Import as a Story Companion story**.)
2. Choose the file. PDF, EPUB, Word (.docx), Markdown and text files work.
3. You see the chapters it found. Rename them, untick what isn't story (contents, copyright page), and use **Merge** when a chapter was cut in two. Nothing is created until you press **Import**.
4. Leave **Build the story bible and summaries with the AI** on if you want the full setup: a summary of every chapter, the characters, places, world rules, timeline, open questions and ideas for what could come next. It reads each chapter once and shows an estimate first. Your chapter text is never changed.

You get a normal story folder, so everything in this tutorial works on it. Skipped the AI step, or it stopped halfway? Run **Build the story bible and chapter summaries from the written chapters** later: it picks up where it stopped.

> Scanned PDFs (pictures of pages) have no text to read, and copy-protected e-books can't be opened. A PDF is the hardest format, so check the chapter list before you import. A Word file or EPUB comes out cleaner.

---

## 3. Write, with suggestions as you go

Open a chapter and write under the plan box. Each time you pause for about two seconds, the paragraph you just wrote is checked, and problems are underlined:

- **Red wavy line:** spelling or grammar
- **Orange wavy line:** punctuation
- **Purple wavy line:** dialogue that sounds stiff or unnatural
- **Blue dotted line:** a sentence that could be clearer

**Tap or click an underline** to see the suggestion and the reason. Choose **Apply**, **Ignore** (it won't show that one again), or **Close**. All suggestions for the open note are also listed at the bottom of the panel.

> [!tip] Settings you might want
> - **Style suggestions per paragraph:** 0 = only grammar and spelling, up to 3 for more feedback.
> - **Pause before checking:** wait longer if checks distract you.
> - **Check every note:** by default only notes inside a story folder are checked.
> - **Check whole note** (panel button) checks every paragraph at once, for example after pasting text in.

---

## 4. Make a passage better

Select a sentence, a paragraph or a whole scene, then **right-click → Improve this passage** (or the **Improve passage** button). With nothing selected, it uses the paragraph the cursor is in.

You get feedback on what works and what doesn't, plus **three different rewrites** (for example *Light touch*, *Tighter*, *More vivid*). Each one explains what changed, so you learn from it. **Use this** puts it in your chapter; **Ctrl/Cmd + Z** undoes it.

---

## 5. Review a chapter

**Review chapter** reads the whole chapter like an editor: what works, notes on pacing, clarity, tension, characters and dialogue, whether it drifts from its plan, and up to 10 passages worth reworking, each with a suggested rewrite. **Show** jumps to the passage; **Apply** replaces it.

---

## 6. Keep the story consistent

**Check continuity** compares the chapter with the story bible and the summaries of earlier chapters. It catches things like:

- eye or hair colour changing between chapters
- days, ages or seasons that don't add up
- a character knowing something they can't know yet
- objects appearing from nowhere

Each problem shows where the established fact comes from, and a fix you can apply.

**Finish chapter** (when a chapter is done) does two things:

1. Saves a **summary** in the chapter's properties. Later continuity checks use it, so they stay fast and cheap.
2. Suggests **new facts** for the story bible (a new scar, a new place, a date). Click **Add to bible** or **Add all**. Anything that *contradicts* the bible is listed separately as a possible mistake and is never added for you.

### The whole book at once

When several chapters are written:

- **Review whole book** (panel) reads every written chapter against the story bible, the plan and the earlier chapters, then lists passages that contradict them or have real mistakes, plus big-picture notes on pacing, loose ends and plan drift. It shows what it will cost first, and skips chapters you haven't edited since the last review (turn on **Review unchanged chapters again** to include them; after an update that adds a new kind of check, every chapter is reviewed once again). It also catches **scenes that belong to another chapter**: it reads the plans of the next chapters, and a scene from one of them showing up too early is listed as *Belongs to another chapter*, one paragraph at a time, ready to delete. Turn on **Also suggest better wording** only if you want style rewrites too: it costs more and never runs out of things to suggest. In the list, **Apply** changes the passage, **Show** jumps to it, **Skip** hides it for good, and **Apply all** does the rest at once. When the fix is a decision only you can make, you get **Fix the chapter** or **Update the bible** instead, so you choose which side is right.
- **Free book checks** (panel) cost nothing and use no AI. They find leftover notes to the author in the text (and can remove them), phrases and sentence openers the book leans on, and chapter titles used twice. **Export book** warns about the same things before it builds your files.

---

## 7. Get ideas when you're stuck

**Ideas** asks for six options that fit your story so far: what could happen next, a stronger ending, a twist, a subplot, how to show a feeling... They're ideas for you to write, not text. **Save to Story ideas** keeps the ones you like in your Story note.

---

## 8. Change the story, or answer its open questions

**Ask AI to change** (panel) is for changes that touch many places: *"Kael is a woman, update everything"*, *"make the whole story take place at night"*, *"rename Dara to Mina everywhere"*. Choose what it may change (this chapter, some chapters, the plan, the bible, or everything), describe the change, and you get a list of exact edits: the old text and the new text. Apply them one by one, or **Apply all**. You can also tick *apply right away*. Before any note is changed, the original is copied to the **Backups** folder inside your story, so nothing is lost. The results of a chapter review or a continuity check also have an **Ask the AI to apply these** button.

**Answer questions** (panel) lists the **Questions to decide** from your Story note. Type your answer, or press **Suggest answers** and pick one. Answers are saved next to the questions (ticked off), and the AI can update the bible and the plans of chapters you haven't written yet to match. This is also how you settle the loose ends found when you import a book.

The AI only makes these changes because you asked. It never edits your chapters on its own.

---

## 9. Let the AI draft chapters (optional)

If you'd rather have a first draft to work from, Story Companion can write chapters for you from your plan.

- **Write this chapter with AI** (command palette): open an **empty** chapter (one with only its plan box) and run it. The draft uses the chapter's plan (or its entry in the Outline note, if the chapter has no plan box), your story bible, the summaries of earlier chapters, the end of the previous chapter, the plans of the next few chapters (so it stops where its own plan stops and doesn't use their scenes), and a sample of your own writing so it matches your voice.
- **Write all remaining empty chapters with AI**: drafts every empty chapter in order, each one following on from the last. A **Stop after this chapter** button stays on screen while it works.
- Set the length in **Settings → Story Companion → Chapter length** (1,500 to 5,000 words).

Chapters that already have text are **never** touched, so your own writing is safe. Each drafted chapter starts with an *AI draft* box (not exported) and gets the property **ai-written: true**. **Export book** then lists those chapters and reminds you that stores like Amazon KDP ask you to declare AI-generated text, and it can add a line saying so to the copyright page. If you rewrite a chapter fully in your own words, remove **ai-written** from its properties.

> [!warning] Cost and quality
> Each chapter is one large request to DeepSeek (a few cents with the default model). Read every draft: AI text can be flat or repeat itself, and it's your book.

---

## 10. Make the cover

**Design a cover** (panel button) draws a cover with code: no AI images. Choose:

- a **style**: *Night sea*, *Sunrise*, *Minimal*, *Art deco*, or ***Your drawing***, which puts your own picture under the title
- a **palette**, the title, subtitle, author name and a tagline
- **Shuffle** for a different variation (stars, waves and hills move)

**Save** creates, in your story's **Publish** folder:
- \`cover-ebook.png\` (1600 x 2560, the size e-book stores want)
- \`cover-itch-630x500.png\` (for itch.io)
- \`cover-paperback-wrap.png\` (back, spine and front, sized for your printed book's page count, with room for the barcode). Export the PDF first so it knows the page count.

---

## 11. Export the book

**Export book** collects every chapter in order (without the plan boxes, comments or links) and creates in **Publish**:

- **EPUB**: for e-readers, phones, Apple Books, Kobo, Google Play Books and KDP
- **Print-ready PDF**: a paperback interior with a title page, copyright page, chapters on new pages, justified text, page numbers and the right margins for binding. Choose the trim size (6 x 9 in is the most common)
- **DOCX**: for Word, for an editor, or for KDP

You can choose which chapters to include (for example only the ones marked *written*), and add a subtitle, a dedication and your copyright line.

> [!warning] Before you publish
> Open the EPUB in a reader app and the PDF in a PDF viewer and look through them. The PDF uses the classic Times font: if your book uses letters it can't show (for example Japanese or Greek), the export will tell you. The EPUB and DOCX are fine with any language.

---

## 12. Marketing pack

**Marketing pack** reads your story notes and writes a **Marketing pack** note in **Publish** with:

- a tagline and a back-cover / store **blurb**
- a short description for itch.io and a full **store page**
- **7 keywords** and **3 categories** (for KDP), and **10 tags** (for itch.io)
- a **launch post**, a **Reddit** post and **3 social posts**
- an **excerpt** (the opening of chapter 1) and the page colours that match your cover
- an **upload checklist** for itch.io and Amazon KDP, and an honest note about AI disclosure

It never invents reviews, awards or comparisons, and keeps the public copy free of spoilers. Edit it like any note.

---

## Privacy: what gets sent

Only what each action needs goes to DeepSeek, over an encrypted connection:

- **checking while you write:** the paragraph you just wrote, plus your character and place names
- **review, continuity, finish:** the chapter, your story bible and the summaries of earlier chapters
- **review whole book, change the story, answer questions:** the chapters or notes involved, your story bible and the summaries of earlier chapters
- **improve:** the selected passage and a little text around it
- **importing a book (AI option):** each chapter's text, one chapter at a time, then the chapter summaries
- **AI chapter drafts:** the chapter's plan and the plans of the next chapters, your story bible, earlier summaries, the end of the previous chapter and a sample of your writing

Nothing is sent while you aren't using it. Your notes stay in your vault. Your API key is stored in this vault's plugin settings.

---

## Quick reference

| I want to... | Do this |
|---|---|
| Start a book | Command palette → *Plan a new story from an idea* |
| Bring in a book I already wrote | Panel → *Import a book*, or command palette → *Import a book I already wrote* |
| Fix an underline | Tap it → Apply |
| Improve a passage | Select it → right-click → *Improve this passage* |
| Get an editor's view | Panel → *Review chapter* |
| Catch contradictions | Panel → *Check continuity* |
| Wrap up a chapter | Panel → *Finish chapter* → *Add all* |
| Review everything written | Panel → *Review whole book* (and *Free book checks*, which cost nothing) |
| Change something everywhere | Panel → *Ask AI to change* |
| Settle the open questions | Panel → *Answer questions* |
| Get unstuck | Panel → *Ideas* |
| Get an AI first draft | Command palette → *Write this chapter with AI* (or *Write all remaining empty chapters with AI*) |
| Make the cover | Panel → *Design a cover* |
| Make the book files | Panel → *Export book* |
| Prepare the launch | Panel → *Marketing pack* |
| Turn checking while I write off or on | Command palette → *Turn checking while I write on or off* |
| Read this again | Panel → *Tutorial* |

Story Companion is free. If it helps you, a tip on Ko-fi is welcome and entirely optional: https://ko-fi.com/raccoonzinho
`;