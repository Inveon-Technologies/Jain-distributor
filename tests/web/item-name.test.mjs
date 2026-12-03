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

test("English mode never invents a Marathi name", () => {
  assert.deepEqual(itemNames(plain, "en"), { primary: "MOOV RS 15", secondary: null });
  assert.deepEqual(itemNames(plain, "mr"), { primary: "मूव्ह ₹15", secondary: "MOOV RS 15" });
  assert.deepEqual(itemNames({ name: "X", marathiName: "  " }, "en"), { primary: "X", secondary: null });
});

test("items without a Marathi name get one made from the English name", async () => {
  const { autoMarathiItemName } = await import("../../utils/itemName.ts");
  assert.equal(autoMarathiItemName("PARLE G RS 10"), "पार्ले जी ₹10");
  assert.equal(autoMarathiItemName("NIVEA BODY LOTION 200ML RS 220"), "निव्हिया बॉडी लोशन 200 मिली ₹220");
  assert.equal(autoMarathiItemName("GRAM FLOUR RS 10"), "बेसन ₹10");
  assert.equal(autoMarathiItemName("ST LOUIS 50 ML RS 288"), "सेंट लुईस 50 मिली ₹288");
  assert.equal(autoMarathiItemName("पार्ले जी"), "पार्ले जी");
});

test("pack units turn into Marathi", async () => {
  const { autoMarathiUnit } = await import("../../utils/itemName.ts");
  assert.equal(autoMarathiUnit("PCS"), "नग");
  assert.equal(autoMarathiUnit("BAG 25 KG"), "गोणी 25 किलो");
  assert.equal(autoMarathiUnit("JAR 205"), "बरणी 205");
  assert.equal(autoMarathiUnit("पाकीट"), "पाकीट");
});
