import { Check, CheckCheck } from "lucide-react";

/**
 * WhatsApp-style ticks for how often an order receipt was printed:
 * nothing before the first print, one green tick after it, two green ticks from the second print on.
 */
export function PrintTicks({ count, language }: { count?: number; language: "mr" | "en" }) {
  if (!count) return null;
  const label = language === "mr" ? `${count} वेळा प्रिंट केली` : `Printed ${count} time${count === 1 ? "" : "s"}`;
  const Icon = count >= 2 ? CheckCheck : Check;
  return (
    <span title={label} aria-label={label} className="inline-flex items-center align-middle text-emerald-500">
      <Icon className="w-[18px] h-[18px]" strokeWidth={2.75} />
    </span>
  );
}
