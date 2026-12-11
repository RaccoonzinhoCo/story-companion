import { test } from "node:test";
import assert from "node:assert/strict";
import { inline, parseChapter, typographic, wordCount } from "../src/book.ts";

test("inline: bold, italic, both, links, snake_case", () => {
  assert.deepEqual(inline("She *never* said **that**."), [{ text: "She " }, { text: "never", i: true }, { text: " said " }, { text: "that", b: true }, { text: "." }]);
  assert.deepEqual(inline("a _quiet_ word"), [{ text: "a " }, { text: "quiet", i: true }, { text: " word" }]);
  assert.deepEqual(inline("my_file_name"), [{ text: "my_file_name" }]);
  assert.deepEqual(inline("***loud***"), [{ text: "loud", b: true, i: true }]);
  assert.deepEqual(inline("see [[Lena|her]] and [[Ines]] %%note%%"), [{ text: "see her and Ines " }]);
  assert.deepEqual(inline("2 * 3 = 6"), [{ text: "2 * 3 = 6" }]);
});

test("parseChapter: title, prose, scene breaks; skips frontmatter, plan callout, comments, code", () => {
  const doc = ["---", "chapter: 1", "summary: x", "---", "# The Cold Coast", "", "> [!plan]- Chapter plan", "> She arrives.", "> - beat", "",
    "First *paragraph*.", "Second line is its own paragraph.", "", "---", "", "After the break.", "%%", "hidden", "%%", "```", "code", "```", "## A heading", "End.", "", "***"].join("\n");
  const c = parseChapter(doc, "01 The Cold Coast.md");
  assert.equal(c.title, "The Cold Coast");
  assert.deepEqual(c.blocks.map((b) => b.type), ["p", "p", "break", "p", "h", "p"]);
  assert.deepEqual(c.blocks[0], { type: "p", runs: [{ text: "First " }, { text: "paragraph", i: true }, { text: "." }] });
  assert.equal(parseChapter("Just text.", "03 The Diary.md").title, "The Diary");
  assert.equal(wordCount({ meta: {}, chapters: [c] }), 12);
});

test("typographic quotes and dashes", () => {
  assert.equal(typographic(`"I don't know," she said -- 'maybe'...`), "“I don’t know,” she said — ‘maybe’…");
});
