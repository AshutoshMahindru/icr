import test from "node:test";
import assert from "node:assert/strict";

import {
  delayForToken,
  focusIndexForLength,
  formatDuration,
  splitTokenAtFocus,
  tokenize
} from "../reader-core.js";

test("tokenize preserves paragraph boundaries", () => {
  const tokens = tokenize("First sentence.\n\nSecond paragraph.");
  assert.equal(tokens.length, 4);
  assert.equal(tokens[2].paragraphBreakBefore, true);
});

test("focus index moves gradually through longer words", () => {
  assert.equal(focusIndexForLength(1), 0);
  assert.equal(focusIndexForLength(5), 1);
  assert.equal(focusIndexForLength(9), 2);
  assert.equal(focusIndexForLength(13), 3);
  assert.equal(focusIndexForLength(20), 4);
});

test("splitTokenAtFocus keeps punctuation", () => {
  assert.deepEqual(splitTokenAtFocus("(reading),"), {
    before: "(re",
    focus: "a",
    after: "ding),"
  });
});

test("sentence punctuation receives a longer delay", () => {
  const plain = tokenize("one two");
  const sentence = tokenize("one. two");
  assert.ok(delayForToken(sentence, 0, 300) > delayForToken(plain, 0, 300));
});

test("formatDuration formats short and long durations", () => {
  assert.equal(formatDuration(42), "42s");
  assert.equal(formatDuration(125), "2:05");
});
