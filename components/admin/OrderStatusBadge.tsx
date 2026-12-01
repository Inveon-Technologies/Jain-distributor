import { Ban, CheckCircle2, Truck } from "lucide-react";
import { translations } from "@/data/translations";
import type { Order } from "@/data/types";

/** Coloured badge for an order's lifecycle status. */
export function OrderStatusBadge({ status, language }: { status: Order["status"]; language: "mr" | "en" }) {
  const t = translations[language];
  if (status === "CANCELLED") {
    return (
      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-red-50 text-red-600 border border-red-200 text-xs font-bold">
        <Ban className="w-3 h-3" />
        <span>{language === "mr" ? "रद्द" : "Cancelled"}</span>
      </span>
    );
  }
  if (status === "DELIVERED") {
    return (
      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-sky-50 text-sky-700 border border-sky-200 text-xs font-bold">
        <Truck className="w-3 h-3" />
        <span>{t.delivered}</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-emerald-50 text-brand-primary border border-emerald-200 text-xs font-bold">
      <CheckCircle2 className="w-3 h-3" />
      <span>{t.confirmed}</span>
    </span>
  );
}
