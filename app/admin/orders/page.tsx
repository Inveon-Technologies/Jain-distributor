"use client";

import React, { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { useApp } from "@/context/AppContext";
import { translations } from "@/data/translations";
import { formatBilingual } from "@/utils/transliterate";
import { BilingualName } from "@/components/common/BilingualName";
import type { Order } from "@/data/types";
import { OrderStatusBadge } from "@/components/admin/OrderStatusBadge";
import { PrintTicks } from "@/components/admin/PrintTicks";
import {
  Search,
  MapPin,
  ArrowRight,
  Ban,
  Trash2,
} from "lucide-react";

export default function AdminOrdersPage() {
  const router = useRouter();
  const { language, orders, shops, villages, salespersons, setOrderStatus, deleteOrder, loading } = useApp();
  const t = translations[language];

  const [searchQuery, setSearchQuery] = useState("");
  const [selectedVillageFilter, setSelectedVillageFilter] = useState("ALL");
  const [selectedSalespersonFilter, setSelectedSalespersonFilter] = useState("ALL");
  /** Order waiting for the admin to confirm a cancel or delete. */
  const [pendingAction, setPendingAction] = useState<{ order: Order; action: "cancel" | "delete" } | null>(null);
  const [working, setWorking] = useState(false);
  const mr = language === "mr";
  // Lookups by id: up to 500 orders x 500 shops was a quarter-million comparisons on every keystroke.
  const shopById = useMemo(() => new Map(shops.map((s) => [s.id, s])), [shops]);
  const villageById = useMemo(() => new Map(villages.map((v) => [v.id, v])), [villages]);
  const salespersonById = useMemo(() => new Map(salespersons.map((s) => [s.id, s])), [salespersons]);

  const confirmPendingAction = async () => {
    if (!pendingAction || working) return;
    setWorking(true);
    const { order, action } = pendingAction;
    const result = action === "delete" ? await deleteOrder(order.id) : await setOrderStatus(order.id, "CANCELLED");
    setWorking(false);
    if (result.success) setPendingAction(null);
  };

  const filteredOrders = orders.filter((order) => {
    const shop = shopById.get(order.shopId);
    const matchesSearch =
      order.displayId.toLowerCase().includes(searchQuery.toLowerCase()) ||
      shop?.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      order.transcribedText.toLowerCase().includes(searchQuery.toLowerCase());

    const matchesVillage =
      selectedVillageFilter === "ALL" || order.villageId === selectedVillageFilter;

    const matchesSalesperson =
      selectedSalespersonFilter === "ALL" || order.salespersonId === selectedSalespersonFilter;

    return matchesSearch && matchesVillage && matchesSalesperson;
  });

  return (
    <div className="space-y-6">
      {/* Top Banner */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-brand-dark tracking-tight">
            {t.manageOrders}
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 font-medium mt-1">
            {language === "mr"
              ? "सर्व गावे व सेल्समन यांच्याकडून प्राप्त झालेल्या व्हॉईस ऑर्डर्सचे व्यवस्थापन करा."
              : "Review and monitor all incoming field sales orders and transcripts in real time."}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <span className="px-3.5 py-1.5 rounded-full bg-emerald-50 text-brand-primary border border-emerald-200 text-xs font-bold">
            {filteredOrders.length} {language === "mr" ? "एकूण ऑर्डर्स" : "Total Orders"}
          </span>
        </div>
      </div>

      {/* Search and Filters */}
      <div className="flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-3.5" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={
              language === "mr"
                ? "ऑर्डर क्रमांक, दुकान किंवा मजकूर शोधा..."
                : "Search by Order ID, shop name, or order text..."
            }
            className="w-full pl-10 pr-4 py-2.5 rounded-2xl bg-white border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-brand-primary/30"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={selectedSalespersonFilter}
            onChange={(e) => setSelectedSalespersonFilter(e.target.value)}
            aria-label={mr ? "सेल्समननुसार ऑर्डर्स" : "Orders by salesperson"}
            className="px-4 py-2.5 rounded-2xl bg-white border border-slate-200 text-xs font-bold text-slate-700 focus:outline-none focus:ring-2 focus:ring-brand-primary/30"
          >
            <option value="ALL">{mr ? "सर्व सेल्समन" : "All Salespersons"}</option>
            {salespersons.map((sp) => (
              <option key={sp.id} value={sp.id}>
                {formatBilingual(sp.name, sp.nameEn ?? "", language)}
              </option>
            ))}
          </select>
          <select
            value={selectedVillageFilter}
            onChange={(e) => setSelectedVillageFilter(e.target.value)}
            className="px-4 py-2.5 rounded-2xl bg-white border border-slate-200 text-xs font-bold text-slate-700 focus:outline-none focus:ring-2 focus:ring-brand-primary/30"
          >
            <option value="ALL">
              {t.allVillages}
            </option>
            {villages.map((v) => (
              <option key={v.id} value={v.id}>
                {formatBilingual(v.marathiName, v.englishName, language)}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Orders Table */}
      <div className="bg-white rounded-3xl border border-slate-200/80 shadow-xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs sm:text-sm">
            <thead>
              <tr className="bg-slate-50 text-slate-600 font-bold border-b border-slate-100">
                <th className="py-3.5 px-4">{t.orderIdLabel}</th>
                <th className="py-3.5 px-4">{language === "mr" ? "दुकान / गाव" : "Shop / Village"}</th>
                <th className="py-3.5 px-4">{t.salespersons}</th>
                <th className="py-3.5 px-4">{t.recordedTextLabel}</th>
                <th className="py-3.5 px-4">{t.status}</th>
                <th className="py-3.5 px-4 text-center">{t.action}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-slate-700 font-medium">
              {loading && orders.length === 0 && (
                <tr>
                  <td colSpan={6} className="p-8 text-center text-slate-400">{mr ? "लोड होत आहे..." : "Loading..."}</td>
                </tr>
              )}
              {filteredOrders.map((order) => {
                const shop = shopById.get(order.shopId);
                const village = villageById.get(order.villageId);
                const sp = salespersonById.get(order.salespersonId);

                return (
                  <tr key={order.id} className="hover:bg-slate-50/70 transition">
                    <td className="py-3.5 px-4 font-mono font-bold text-brand-dark">
                      <span className="inline-flex items-center gap-1">
                        {order.displayId}
                        <PrintTicks count={order.printCount} language={language} />
                      </span>
                      <span className="block text-[10px] text-slate-400 font-normal">
                        {order.createdAt}
                      </span>
                    </td>

                    <td className="py-3.5 px-4">
                      <strong className="text-slate-900 block font-bold">
                        <BilingualName
                          mr={shop?.name}
                          en={shop?.nameEn}
                          secondaryClassName="text-xs font-normal text-slate-500 ml-1.5"
                        />
                      </strong>
                      <span className="text-xs text-slate-500 font-medium flex items-center gap-1 mt-0.5">
                        <MapPin className="w-3 h-3 text-emerald-600" />
                        <BilingualName
                          mr={village?.marathiName}
                          en={village?.englishName}
                          secondaryClassName="text-[11px] font-normal text-slate-400 ml-1"
                        />
                      </span>
                    </td>

                    <td className="py-3.5 px-4 font-semibold text-slate-800">
                      <BilingualName
                        mr={sp?.name}
                        en={sp?.nameEn}
                        secondaryClassName="text-xs font-normal text-slate-500 ml-1"
                      />
                    </td>

                    <td className="py-3.5 px-4 max-w-xs">
                      <p className="truncate text-xs font-semibold text-slate-800 bg-emerald-50/40 p-1.5 rounded-lg border border-emerald-100">
                        &ldquo;{order.transcribedText}&rdquo;
                      </p>
                    </td>

                    <td className="py-3.5 px-4">
                      <OrderStatusBadge status={order.status} language={language} />
                    </td>

                    <td className="py-3.5 px-4">
                      <div className="flex items-center justify-center gap-1">
                        <button
                          type="button"
                          onClick={() => router.push(`/admin/orders/${order.id}`)}
                          className="px-3 py-1.5 rounded-xl border border-brand-primary text-brand-primary hover:bg-emerald-50 font-bold text-xs flex items-center gap-1 whitespace-nowrap transition cursor-pointer"
                        >
                          <span>{t.viewDetails}</span>
                          <ArrowRight className="w-3.5 h-3.5" />
                        </button>
                        {order.status !== "CANCELLED" && (
                          <button
                            type="button"
                            onClick={() => setPendingAction({ order, action: "cancel" })}
                            title={mr ? "ऑर्डर रद्द करा" : "Cancel order"}
                            className="p-1.5 text-slate-400 hover:text-amber-600 hover:bg-amber-50 rounded-xl transition cursor-pointer"
                          >
                            <Ban className="w-4 h-4" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setPendingAction({ order, action: "delete" })}
                          title={mr ? "ऑर्डर हटवा" : "Delete order"}
                          className="p-1.5 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-xl transition cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Cancel / Delete Confirmation Modal */}
      {pendingAction && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl p-6 sm:p-7 max-w-sm w-full shadow-2xl border border-slate-100 space-y-4">
            <div className="flex items-center gap-3">
              <div
                className={`w-10 h-10 rounded-2xl flex items-center justify-center shrink-0 ${
                  pendingAction.action === "delete" ? "bg-red-50 text-red-600" : "bg-amber-50 text-amber-600"
                }`}
              >
                {pendingAction.action === "delete" ? <Trash2 className="w-5 h-5" /> : <Ban className="w-5 h-5" />}
              </div>
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  {pendingAction.action === "delete"
                    ? mr ? "ऑर्डर हटवायची?" : "Delete this order?"
                    : mr ? "ऑर्डर रद्द करायची?" : "Cancel this order?"}
                </h3>
                <span className="text-xs text-slate-600 font-mono font-bold">{pendingAction.order.displayId}</span>
              </div>
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">
              {pendingAction.action === "delete"
                ? mr
                  ? "ही ऑर्डर सर्व याद्या, डॅशबोर्ड आणि अहवालांमधून काढली जाईल."
                  : "The order will be removed from all lists, the dashboard and reports."
                : mr
                  ? "ऑर्डर यादीत 'रद्द' म्हणून दिसेल आणि विक्रीच्या आकड्यांत मोजली जाणार नाही."
                  : "The order stays in the list as Cancelled and is no longer counted in sales."}
            </p>
            <div className="flex gap-2 pt-1">
              <button
                type="button"
                onClick={() => setPendingAction(null)}
                className="flex-1 py-2 px-3 rounded-xl border border-slate-200 text-slate-600 font-bold text-xs hover:bg-slate-50 cursor-pointer"
              >
                {mr ? "मागे" : "Go Back"}
              </button>
              <button
                type="button"
                onClick={confirmPendingAction}
                disabled={working}
                className={`flex-1 py-2 px-3 rounded-xl text-white font-bold text-xs shadow-xs transition cursor-pointer disabled:opacity-60 ${
                  pendingAction.action === "delete" ? "bg-red-600 hover:bg-red-700" : "bg-amber-600 hover:bg-amber-700"
                }`}
              >
                {pendingAction.action === "delete"
                  ? mr ? "होय, हटवा" : "Yes, Delete"
                  : mr ? "होय, रद्द करा" : "Yes, Cancel Order"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
