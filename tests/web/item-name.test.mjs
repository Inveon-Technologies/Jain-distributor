// Item lists show the Marathi name first when the app is in Marathi, and fall back to the English
// billing name for items that have no Marathi name yet.
//   node --experimental-strip-types --test tests/web/
import assert from "node:assert/strict";
import { test } from "node:test";
import { itemNames } from "../../utils/itemName.ts";

const parle = { name: "PARLE G RS 10", marathiName: "पार्ले जी ₹10" };
const plain = { name: "MOOV RS 15", marathiName: null };

test("Marathi leads in Marathi, English underneath", () => {
  assert.deepEqual(itemNames(parle, "mr"), { primary: "पार्ले जी ₹10", secondary: "PARLE G RS 10" });
});

test("English leads in English", () => {
  assert.deepEqual(itemNames(parle, "en"), { primary: "PARLE G RS 10", secondary: "पार्ले जी ₹10" });
});

test("no Marathi name falls back to English", () => {
  assert.deepEqual(itemNames(plain, "mr"), { primary: "MOOV RS 15", secondary: null });
  assert.deepEqual(itemNames({ name: "X", marathiName: "  " }, "mr"), { primary: "X", secondary: null });
});
