import { test } from "node:test";
import assert from "node:assert/strict";
import { checkBook, scrubNotes, strayNotes } from "../src/bookcheck.ts";

test("strayNotes: finds an instruction left in the prose, not dialogue or normal paragraphs", () => {
  const t = 'I had been part of her once.\n\nKeep the first and last; vary the middle one, e.g. "I pulsed. Once. Twice. Three times."\n\n"Keep the engine running," Wren said, "for example until dawn."\n\nShe tried to keep calm.';
  const n = strayNotes(t);
  assert.equal(n.length, 1);
  assert.match(n[0].line, /^Keep the first and last/);
});

test("strayNotes: labels, brackets and comments", () => {
  assert.equal(strayNotes("Note: add more tension here.").length, 1);
  assert.equal(strayNotes("[expand this scene with sensory detail]").length, 1);
  assert.equal(strayNotes("A link to [[Nova]] is fine.").length, 0);
  assert.equal(strayNotes("It was done.\n\n<!-- cut this -->").length, 1);
});

test("scrubNotes removes only the stray paragraphs", () => {
  const r = scrubNotes("One.\n\nTODO: rewrite this scene.\n\nTwo.");
  assert.equal(r.removed, 1);
  assert.equal(r.text, "One.\n\nTwo.");
  assert.equal(scrubNotes("Fine.\n\nAlso fine.").removed, 0);
});

test("checkBook: repeated phrases, openers and duplicate titles", () => {
  const chapters = [];
  for (let i = 0; i < 12; i++) chapters.push({ name: `Ch ${i + 1}`, title: i % 6 === 0 ? "The Plan" : `Title ${i}`,
    text: `I remembered the smell of burning metal and the silent dark. Day ${i} went by. I remembered the smell of burning metal again, slowly. ` + "Nova walked to the window and watched the stars for a while. ".repeat(2) });
  const r = checkBook(chapters);
  assert.ok(r.repeats.some((x) => x.phrase.includes("smell of burning metal") && x.count >= 12));
  assert.ok(r.openers.length === 0 || r.openers.every((o) => o.count >= 25));
  assert.equal(r.duplicateTitles.length, 1);
  assert.equal(r.duplicateTitles[0].names.length, 2);
  assert.equal(r.notes.length, 0);
});
