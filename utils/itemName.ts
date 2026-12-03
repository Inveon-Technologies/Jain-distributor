/**
 * Which Item Master name to show first. In Marathi the item's Marathi name leads, with the English
 * billing name underneath; items without a Marathi name show only the English name. In English
 * the billing name leads and the Marathi name (if any) is the second line.
 */
export function itemNames(
  item: { name: string; marathiName?: string | null },
  language: "mr" | "en",
): { primary: string; secondary: string | null } {
  const mr = item.marathiName?.trim() || null;
  if (language === "mr" && mr) return { primary: mr, secondary: item.name };
  return { primary: item.name, secondary: mr };
}
