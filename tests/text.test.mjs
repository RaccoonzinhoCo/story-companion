import { test } from "node:test";
import assert from "node:assert/strict";
import { dropConflicting, findQuote, proseBlocks, placeIssues, parseJsonLoose, planCallout, proseOnly, safeFileName } from "../src/text.ts";

test("findQuote: exact, nearest to hint", () => {
  const t = "the cat sat. the cat ran.";
  assert.deepEqual(findQuote(t, "the cat", 0), [0, 7]);
  assert.deepEqual(findQuote(t, "the cat", 14), [13, 20]);
});

test("findQuote: curly vs straight quotes, extra spaces, case", () => {
  const t = "“I don’t know,”  she said.";
  const r = findQuote(t, "\"I don't know,\" she said.");
  assert.ok(r); assert.equal(t.slice(r[0], r[1]), t);
  const r2 = findQuote("Mara Walked home.", "mara walked");
  assert.deepEqual(r2, [0, 11]);
  assert.equal(findQuote("abc", "xyz"), null);
  assert.equal(findQuote("abc", "  "), null);
});

test("findQuote: ellipsis character", () => {
  const t = "Wait… what?";
  const r = findQuote(t, "Wait... what?");
  assert.deepEqual(r, [0, t.length]);
});

test("proseBlocks skips frontmatter, headings, callouts, code, comments", () => {
  const doc = [
    "---", "chapter: 1", "summary: x", "---",
    "# Title", "",
    "> [!plan]- Chapter plan", "> She arrives.", "",
    "First paragraph line one.", "line two.", "",
    "```", "code here", "```",
    "%%", "hidden note", "%%",
    "Second paragraph.",
  ].join("\n");
  const b = proseBlocks(doc);
  assert.equal(b.length, 2);
  assert.equal(b[0].text, "First paragraph line one.\nline two.");
  assert.equal(doc.slice(b[0].from, b[0].to), b[0].text);
  assert.equal(doc.slice(b[1].from, b[1].to), "Second paragraph.");
  assert.equal(proseOnly(doc), "First paragraph line one.\nline two.\n\nSecond paragraph.");
  assert.equal(planCallout(doc), "She arrives.");
});

test("proseBlocks: no frontmatter, Windows-free text, unclosed frontmatter", () => {
  assert.equal(proseBlocks("Hello.\n\nWorld.").length, 2);
  assert.equal(proseBlocks("---\nnot closed\nText")[0].text, "not closed\nText");
});

test("placeIssues: finds, drops no-ops, overlaps and junk", () => {
  const p = "Their going too the market, he said.";
  const issues = placeIssues(p, [
    { type: "grammar", quote: "Their going", suggestion: "They're going", reason: "r" },
    { type: "spelling", quote: "too the", suggestion: "to the", reason: "r" },
    { type: "style", quote: "Their going too", suggestion: "x", reason: "overlap" },
    { type: "grammar", quote: "market", suggestion: "market", reason: "no-op" },
    { type: "weird", quote: "he said", suggestion: "she said", reason: "unknown type" },
    { quote: "not there", suggestion: "x" },
    null, { quote: 5 },
  ]);
  assert.equal(issues.length, 3);
  assert.deepEqual(issues.map((i) => [p.slice(i.from, i.to), i.type]), [["Their going", "grammar"], ["too the", "spelling"], ["he said", "style"]]);
});

test("parseJsonLoose handles fences and chatter", () => {
  assert.deepEqual(parseJsonLoose('```json\n{"a":1}\n```'), { a: 1 });
  assert.deepEqual(parseJsonLoose('Sure! {"a":[1,2]} hope it helps'), { a: [1, 2] });
  assert.throws(() => parseJsonLoose("nope"));
});

test("safeFileName", () => {
  assert.equal(safeFileName('What: a "story"?'), "What a story");
  assert.equal(safeFileName("  ...  "), "Untitled");
  assert.equal(safeFileName("Chapter 1."), "Chapter 1");
});

test("dropConflicting removes facts that repeat a conflict, keeps the rest", () => {
  const conflicts = ["The chapter says Lena has blonde hair, but the bible describes her with dark hair.",
    "The chapter has Lena already knowing about her grandfather's role in the shipwreck on her first day."];
  const facts = [
    { fact: "Lena has blonde hair, contrary to the bible's description of dark hair." },
    { fact: "Lena already knows her grandfather let a ship break on the rocks and that the town kept quiet." },
    { fact: "Ines meets Lena at the bus stop wearing an oversized green raincoat." },
    { fact: "Lena's room has a blue blanket and a desk with a drawer that doesn't close." },
    { fact: "Lena arrives with a single suitcase." },
  ];
  assert.deepEqual(dropConflicting(facts, conflicts).map((f) => f.fact.slice(0, 12)), ["Ines meets L", "Lena's room ", "Lena arrives"]);
});

test("reply readers never throw on odd JSON", async () => {
  const { obj, arr, str, strs, objs } = await import("../src/text.ts");
  assert.deepEqual(obj(null), {}); assert.deepEqual(obj([1]), {}); assert.deepEqual(obj({ a: 1 }), { a: 1 });
  assert.deepEqual(arr("x"), []); assert.deepEqual(arr([1, 2]), [1, 2]);
  assert.equal(str(undefined), ""); assert.equal(str(3), "3"); assert.equal(str({}), ""); assert.equal(str(null, "d"), "d");
  assert.deepEqual(strs(["a", 2, { x: 1 }]), ["a", "2", ""]);
  assert.deepEqual(objs([{ a: 1 }, "b", null, [1]]), [{ a: 1 }]);
});

import { chapterFromReply } from "../src/text.ts";
test("chapterFromReply: string, list of paragraphs, other key, too short", () => {
  const p = "The rain had not stopped for three days. ".repeat(6);
  assert.equal(chapterFromReply({ chapter: p }), p.trim());
  assert.equal(chapterFromReply({ chapter: [p, p] }), `${p.trim()}\n\n${p.trim()}`);
  assert.equal(chapterFromReply({ chapter: { paragraphs: [p] } }), p.trim());
  assert.equal(chapterFromReply({ text: p }), p.trim());
  assert.equal(chapterFromReply({ chapter: "short", summary: p }), "");
});
