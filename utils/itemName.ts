import { ITEM_PHRASES_MR, ITEM_WORDS_MR } from "../data/itemWordsMr.ts";
import { isDevanagari, transliterateEnglishWord } from "./transliterate.ts";

const LETTERS_MR: Record<string, string> = {
  A: "ए", B: "बी", C: "सी", D: "डी", E: "ई", F: "एफ", G: "जी", H: "एच", I: "आय", J: "जे", K: "के",
  L: "एल", M: "एम", N: "एन", O: "ओ", P: "पी", Q: "क्यू", R: "आर", S: "एस", T: "टी", U: "यू",
  V: "व्ही", W: "डब्ल्यू", X: "एक्स", Y: "वाय", Z: "झेड",
};

/** Pack-size units: written after a number, with a space ("200ML" → "200 मिली"). */
const UNITS_MR: Record<string, string> = {
  ML: "मिली", GM: "ग्रॅम", GMS: "ग्रॅम", G: "ग्रॅम", KG: "किलो", LTR: "लिटर", L: "लिटर", CM: "सेमी",
  PCS: "नग", M: "मीटर", CT: "नग",
};

function wordToMarathi(word: string, afterNumber: boolean): string {
  const w = word.toUpperCase();
  if (afterNumber && UNITS_MR[w]) return UNITS_MR[w];
  if (ITEM_WORDS_MR[w]) return ITEM_WORDS_MR[w];
  if (UNITS_MR[w] && w.length > 1) return UNITS_MR[w];
  // Short codes and words without vowels are abbreviations: spell them letter by letter.
  if (w.length <= 3 || !/[AEIOUY]/.test(w)) return w.split("").map((c) => LETTERS_MR[c] ?? c).join("");
  return transliterateEnglishWord(w.toLowerCase());
}

/**
 * Turns an English billing name such as "PARLE G RS 10" or "NIVEA BODY LOTION 200ML RS 220" into
 * Marathi ("पार्ले जी ₹10", "निव्हिया बॉडी लोशन 200 मिली ₹220"). Brand names keep their sound,
 * common words are translated, and prices use ₹.
 */
export function autoMarathiItemName(name: string): string {
  if (!name || isDevanagari(name)) return name;
  let text = ` ${name.toUpperCase()} `;
  const phrases: string[] = [];
  for (const [en, mr] of Object.entries(ITEM_PHRASES_MR)) {
    const re = new RegExp(`(^|[^A-Z])${en.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?=[^A-Z]|$)`, "g");
    text = text.replace(re, (_, pre: string) => `${pre}\u0000${phrases.push(mr) - 1}\u0000`);
  }
  // "RS 10" / "RS.10" → "₹10"
  text = text.replace(/(^|[^A-Z])RS\.?\s*(?=\d)/g, "$1₹");
  text = text.replace(/(^|[^A-Z])RS\.?(?=[^A-Z]|$)/g, "$1₹");
  const out = text.replace(/\u0000(\d+)\u0000|([A-Z]+)/g, (m, idx: string | undefined, word: string, offset: number) => {
    if (idx !== undefined) return phrases[Number(idx)];
    const afterNumber = /\d$/.test(text.slice(0, offset));
    const mr = wordToMarathi(word, afterNumber);
    return afterNumber ? ` ${mr}` : mr;
  });
  return out.replace(/\s+/g, " ").trim();
}

const PACK_UNITS_MR: Record<string, string> = {
  PCS: "नग", PC: "नग", NOS: "नग", UNIT: "नग", PKT: "पाकीट", JAR: "बरणी", BOX: "बॉक्स", PATTI: "पट्टी",
  GATTU: "गठ्ठा", DOZ: "डझन", DZN: "डझन", KG: "किलो", GM: "ग्रॅम", BAG: "गोणी", DABBA: "डबा",
  TRAY: "ट्रे", COMBO: "कॉम्बो", PUDA: "पुडा", POUCH: "पाउच", GROSS: "ग्रोस", TIN: "डबा", CAN: "कॅन",
  BUNDLE: "बंडल", BOTTLE: "बाटली", BTL: "बाटली", LTR: "लिटर", ML: "मिली", FREE: "फ्री", FR: "फ्री",
};

/** "PCS" → "नग", "BAG 25 KG" → "गोणी 25 किलो", "PKT 24" → "पाकीट 24". Already-Marathi units stay. */
export function autoMarathiUnit(unit: string): string {
  if (!unit || isDevanagari(unit)) return unit;
  return unit.replace(/[A-Za-z]+/g, (w) => PACK_UNITS_MR[w.toUpperCase()] ?? wordToMarathi(w, false));
}

/**
 * Which Item Master name to show first. In Marathi the item's Marathi name leads, with the English
 * billing name underneath; items without a saved Marathi name get one made automatically from the
 * English name. In English the billing name leads and the saved Marathi name (if any) is the
 * second line.
 */
export function itemNames(
  item: { name: string; marathiName?: string | null },
  language: "mr" | "en",
): { primary: string; secondary: string | null } {
  const mr = item.marathiName?.trim() || null;
  if (language === "mr") {
    const shown = mr || autoMarathiItemName(item.name);
    return { primary: shown, secondary: shown === item.name ? null : item.name };
  }
  return { primary: item.name, secondary: mr };
}
