import test from "node:test";
import assert from "node:assert/strict";
import { getExtractionRule } from "../extraction-rules.js";

test("website extraction rules match root domains and subdomains", () => {
  assert.equal(getExtractionRule("en.wikipedia.org")?.id, "wikipedia");
  assert.equal(getExtractionRule("www.bbc.co.uk")?.id, "bbc");
  assert.equal(getExtractionRule("newsletter.substack.com")?.id, "substack");
});

test("unknown websites use the generic extraction fallback", () => {
  assert.equal(getExtractionRule("example.com"), null);
  assert.equal(getExtractionRule(""), null);
});
