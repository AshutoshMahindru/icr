import test from "node:test";
import assert from "node:assert/strict";

import {
  classifyReadingUnit,
  createSessionId,
  delayForToken,
  focusIndexForLength,
  formatDuration,
  nextSentenceIndex,
  previousSentenceIndex,
  splitTokenAtFocus,
  tokenize
} from "../reader-core.js";

test("tokenize preserves paragraph boundaries", () => {
  const tokens = tokenize("First sentence.\n\nSecond paragraph.");
  assert.equal(tokens.length, 4);
  assert.equal(tokens[2].paragraphBreakBefore, true);
  assert.equal(tokens[2].sentenceStart, true);
});

test("tokenize groups common written dates", () => {
  const tokens = tokenize("The meeting is on July 25, 2026 at noon.");
  assert.deepEqual(tokens.map((token) => token.raw), [
    "The", "meeting", "is", "on", "July 25, 2026", "at", "noon."
  ]);
  assert.equal(tokens[4].kind, "date");
});

test("tokenize groups day-first dates and numeric quantities", () => {
  const tokens = tokenize("On 25 July 2026 output reached 1.25 million units.");
  assert.deepEqual(tokens.map((token) => token.raw), [
    "On", "25 July 2026", "output", "reached", "1.25 million", "units."
  ]);
  assert.equal(tokens[1].kind, "date");
  assert.equal(tokens[4].kind, "number");
});

test("tokenize groups currencies and percentages", () => {
  const tokens = tokenize("Revenue was £ 1,250 million, up 15 per cent.");
  assert.deepEqual(tokens.map((token) => token.raw), [
    "Revenue", "was", "£1,250 million,", "up", "15 per cent."
  ]);
  assert.equal(tokens[2].kind, "number");
  assert.equal(tokens[4].kind, "number");
});

test("tokenize groups written times and recognises terminal date punctuation", () => {
  const tokens = tokenize("The event starts July 25, 2026. Doors open at 10:30 am.");
  assert.equal(tokens[3].raw, "July 25, 2026.");
  assert.equal(tokens[3].kind, "date");
  assert.ok(tokens.some((token) => token.raw === "10:30 am." && token.kind === "number"));
});

test("decimal numbers and abbreviations do not create false sentence boundaries", () => {
  const tokens = tokenize("Dr. Rao measured 3.14 litres. Results improved.");
  assert.equal(tokens[0].sentenceEnd, false);
  assert.equal(tokens[3].sentenceEnd, true);
  assert.equal(tokens[4].sentenceStart, true);
});

test("sentence navigation moves to sentence starts", () => {
  const tokens = tokenize("First sentence here. Second sentence now. Third one.");
  assert.equal(nextSentenceIndex(tokens, 0), 3);
  assert.equal(nextSentenceIndex(tokens, 4), 6);
  assert.equal(previousSentenceIndex(tokens, 4), 3);
  assert.equal(previousSentenceIndex(tokens, 3), 0);
});

test("focus index moves gradually through longer words", () => {
  assert.equal(focusIndexForLength(1), 0);
  assert.equal(focusIndexForLength(5), 1);
  assert.equal(focusIndexForLength(9), 2);
  assert.equal(focusIndexForLength(13), 3);
  assert.equal(focusIndexForLength(20), 4);
});

test("splitTokenAtFocus keeps punctuation and spaces", () => {
  assert.deepEqual(splitTokenAtFocus("(reading),"), {
    before: "(re",
    focus: "a",
    after: "ding),"
  });

  const splitDate = splitTokenAtFocus("July 25, 2026");
  assert.equal(`${splitDate.before}${splitDate.focus}${splitDate.after}`, "July 25, 2026");
});

test("dates and sentence punctuation receive longer delays", () => {
  const plain = tokenize("one two");
  const sentence = tokenize("one. two");
  const date = tokenize("July 25, 2026 arrives");
  assert.ok(delayForToken(sentence, 0, 300) > delayForToken(plain, 0, 300));
  assert.ok(delayForToken(date, 0, 300) > delayForToken(plain, 0, 300));
});

test("session identifiers are stable and content-specific", () => {
  const first = createSessionId("Same text", "https://example.com/article");
  const second = createSessionId("Same   text", "https://example.com/article");
  const different = createSessionId("Different text", "https://example.com/article");
  assert.equal(first, second);
  assert.notEqual(first, different);
});

test("classifyReadingUnit recognises dates, numbers, and words", () => {
  assert.equal(classifyReadingUnit("2026-07-25"), "date");
  assert.equal(classifyReadingUnit("£1,250 million"), "number");
  assert.equal(classifyReadingUnit("reading"), "word");
});

test("formatDuration formats short and long durations", () => {
  assert.equal(formatDuration(42), "42s");
  assert.equal(formatDuration(125), "2:05");
});
