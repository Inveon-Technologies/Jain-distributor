// Unit tests for the web app's Marathi <-> English helpers.
// Run with Node's built-in runner (no extra dependencies):
//   node --experimental-strip-types --test tests/web/
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  autoBilingualName,
  formatBilingual,
  getBilingualParts,
  isDevanagari,
  transliterateEnglishToMarathi,
  transliterateMarathiToEnglish,
} from "../../utils/transliterate.ts";

describe("isDevanagari", () => {
  it("detects Marathi script", () => {
    assert.equal(isDevanagari("सांगोला"), true);
    assert.equal(isDevanagari("Sangola 12"), false);
    assert.equal(isDevanagari(""), false);
  });
});

describe("transliteration", () => {
  it("round-trips well-known village names", () => {
    assert.equal(transliterateEnglishToMarathi("Sangola"), "सांगोला");
    assert.equal(transliterateMarathiToEnglish("सांगोला"), "Sangola");
  });

  it("returns empty output for empty input", () => {
    assert.equal(transliterateEnglishToMarathi(""), "");
    assert.equal(transliterateMarathiToEnglish(""), "");
  });
});

describe("autoBilingualName", () => {
  it("derives Marathi from English and capitalises the English", () => {
    const r = autoBilingualName("pandharpur");
    assert.equal(r.en, "Pandharpur");
    assert.ok(isDevanagari(r.mr));
  });

  it("keeps Marathi input as typed and derives English", () => {
    const r = autoBilingualName("  पंढरपूर ");
    assert.equal(r.mr, "पंढरपूर");
    assert.equal(r.en, "Pandharpur");
  });

  it("handles blank input", () => {
    assert.deepEqual(autoBilingualName("   "), { mr: "", en: "" });
  });
});

describe("bilingual display", () => {
  it("puts the current language first", () => {
    assert.equal(formatBilingual("सांगोला", "Sangola", "mr"), "सांगोला (Sangola)");
    assert.equal(formatBilingual("सांगोला", "Sangola", "en"), "Sangola (सांगोला)");
  });

  it("falls back to whichever name exists", () => {
    assert.deepEqual(getBilingualParts("", "Sangola", "mr"), { primary: "Sangola" });
    assert.deepEqual(getBilingualParts("सांगोला", undefined, "en"), { primary: "सांगोला" });
    assert.deepEqual(getBilingualParts(undefined, undefined, "en"), { primary: "" });
  });

  it("does not repeat identical names", () => {
    assert.equal(formatBilingual("ABC", "abc", "en"), "ABC");
  });
});
