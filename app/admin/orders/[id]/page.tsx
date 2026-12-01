"use client";

import React, { useState, useEffect } from "react";
import { useRouter, useParams } from "next/navigation";
import { useApp } from "@/context/AppContext";
import { DataGate } from "@/components/common/DataGate";
import { translations } from "@/data/translations";
import { BilingualName } from "@/components/common/BilingualName";
import { apiFetch, toOrder, ApiOrder } from "@/lib/api";
import type { Order, OrderItem, Salesperson, Shop, Village } from "@/data/types";
import { OrderStatusBadge } from "@/components/admin/OrderStatusBadge";
import {
  ArrowLeft,
  Store,
  User,
  Mic,
  Package,
  Printer,
} from "lucide-react";

type PrintLang = "mr" | "en";

const DEVANAGARI = /[\u0900-\u097F]/;

/**
 * Item name and unit for the printed receipt. Lines are stored as "मराठी (English)" or, for Item
 * Master lines, as the Marathi/spoken name plus the master's English name. Marathi falls back to
 * English when the item has no Marathi name.
 */
function printedItem(it: OrderItem, lang: PrintLang): { name: string; unit: string } {
  const nameMatch = it.name.match(/^(.*?)\s*\((.*?)\)$/);
  const unitMatch = it.unit.match(/^(.*?)\s*\((.*?)\)$/);
  const mrName = nameMatch ? nameMatch[1] : it.name;
  const enName = it.itemName || (nameMatch ? nameMatch[2] : it.name);
  if (lang === "en") return { name: enName, unit: unitMatch ? unitMatch[2] : it.unit };
  return {
    name: DEVANAGARI.test(mrName) ? mrName : enName,
    unit: unitMatch ? unitMatch[1] : it.unit,
  };
}

type Raw<K extends string> = { id: string } & Partial<Record<K, string | null>>;
/** What GET /orders/:id returns next to the order itself. */
interface OrderMeta {
  shop?: Raw<"name" | "nameEn" | "ownerName" | "ownerNameEn" | "mobile" | "address">;
  village?: Raw<"marathiName" | "englishName">;
  salesperson?: Raw<"name" | "nameEn" | "mobile">;
}
interface FetchedMeta {
  shop?: Shop;
  village?: Pick<Village, "id" | "marathiName" | "englishName"> & { taluka?: string };
  salesperson?: Salesperson;
}

export default function OrderDetailsPage() {
  const router = useRouter();
  const params = useParams();
  const orderId = params?.id as string;
  const { language, orders, shops, villages, salespersons } = useApp();
  const t = translations[language];

  const contextOrder = orders.find((o) => o.id === orderId);
  const [fetchedOrder, setFetchedOrder] = useState<Order | null>(null);
  const [fetchedMeta, setFetchedMeta] = useState<FetchedMeta | null>(null);
  const [isLoading, setIsLoading] = useState(!contextOrder);

  useEffect(() => {
    if (!contextOrder && orderId) {
      setIsLoading(true);
      apiFetch<{ data: ApiOrder & OrderMeta }>(`/orders/${orderId}`)
        .then((res) => {
          setFetchedOrder(toOrder(res.data));
          setFetchedMeta({
            shop: res.data.shop
              ? {
                  id: res.data.shop.id,
                  name: res.data.shop.name ?? "",
                  nameEn: res.data.shop.nameEn ?? "",
                  owner: res.data.shop.ownerName || "",
                  ownerEn: res.data.shop.ownerNameEn ?? "",
                  mobile: res.data.shop.mobile || "",
                  address: res.data.shop.address || "",
                  addressEn: "",
                  outstandingBalance: 0,
                  villageId: res.data.villageId,
                }
              : undefined,
            village: res.data.village
              ? {
                  id: res.data.village.id,
                  marathiName: res.data.village.marathiName ?? "",
                  englishName: res.data.village.englishName ?? "",
                }
              : undefined,
            salesperson: res.data.salesperson
              ? {
                  id: res.data.salesperson.id,
                  name: res.data.salesperson.name ?? "",
                  nameEn: res.data.salesperson.nameEn ?? "",
                  email: "",
                  mobile: res.data.salesperson.mobile || "",
                  status: "ACTIVE",
                  todayVisits: 0,
                  todayOrders: 0,
                  assignedVillages: [],
                }
              : undefined,
          });
        })
        .catch(() => {
          setFetchedOrder(null);
        })
        .finally(() => {
          setIsLoading(false);
        });
    }
  }, [contextOrder, orderId]);

  const order = contextOrder || fetchedOrder;
  const shop = shops.find((s) => s.id === order?.shopId) || fetchedMeta?.shop;
  const village = villages.find((v) => v.id === order?.villageId) || fetchedMeta?.village;
  const salesperson = salespersons.find((s) => s.id === order?.salespersonId) || fetchedMeta?.salesperson;

  /** Language of the printed receipt; the admin picks it each time they print. */
  const [printLang, setPrintLang] = useState<PrintLang>(language);
  const [printMenuOpen, setPrintMenuOpen] = useState(false);
  /** Picks the Marathi or English text for the printed receipt. */
  const P = (mrText: string | null | undefined, enText: string | null | undefined) =>
    (printLang === "mr" ? mrText : enText) ?? "";

  const handlePrint = (lang: PrintLang) => {
    setPrintLang(lang);
    setPrintMenuOpen(false);
    // Let React render the receipt in the chosen language before the print dialog opens.
    if (typeof window !== "undefined") setTimeout(() => window.print(), 50);
  };

  const statusLabel =
    order?.status === "CANCELLED"
      ? P("रद्द", "Cancelled")
      : order?.status === "DELIVERED"
        ? P("वितरीत", "Delivered")
        : P("निश्चित", "Confirmed");

  const totalQuantity =
    order?.items.reduce((acc, curr) => acc + curr.quantity, 0) || 0;

  if (isLoading) {
    return (
      <div className="p-8 text-center text-slate-400">
        {language === "mr" ? "ऑर्डर लोड होत आहे..." : "Loading order..."}
      </div>
    );
  }

  if (!order) {
    return (
      <DataGate ready={false} emptyMr="ऑर्डर सापडली नाही." emptyEn="Order not found." href="/admin/orders" linkMr="ऑर्डर्स यादी" linkEn="All orders">
        {null}
      </DataGate>
    );
  }

  return (
    <>
      {/* ========================================================================= */}
      {/* 1. SCREEN VIEW (Hidden during print)                                      */}
      {/* ========================================================================= */}
      <div className="space-y-6 print:hidden">
        {printMenuOpen && (
          <div
            className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-4"
            onClick={() => setPrintMenuOpen(false)}
          >
            <div
              className="bg-white rounded-3xl p-6 max-w-sm w-full shadow-2xl border border-slate-100 space-y-4"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-2xl bg-emerald-50 text-brand-primary flex items-center justify-center shrink-0">
                  <Printer className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-900">
                    {language === "mr" ? "पावती कोणत्या भाषेत प्रिंट करायची?" : "Print the receipt in which language?"}
                  </h3>
                  <span className="text-xs text-slate-500 font-mono font-bold">{order.displayId}</span>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => handlePrint("mr")}
                  className="py-3 rounded-xl bg-brand-primary hover:bg-brand-deep text-white font-bold text-sm transition cursor-pointer"
                >
                  मराठी
                </button>
                <button
                  type="button"
                  onClick={() => handlePrint("en")}
                  className="py-3 rounded-xl border-2 border-brand-primary text-brand-primary hover:bg-emerald-50 font-bold text-sm transition cursor-pointer"
                >
                  English
                </button>
              </div>
              <p className="text-[11px] text-slate-400">
                {language === "mr"
                  ? "ज्या वस्तूंचे मराठी नाव आयटम मास्टरमध्ये नाही, त्या इंग्रजी नावाने छापल्या जातील."
                  : "Items without a Marathi name in the Item Master print with their English name."}
              </p>
            </div>
          </div>
        )}
        {/* Top Header & Breadcrumb Back */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <button
              type="button"
              onClick={() => router.push("/admin/orders")}
              className="inline-flex items-center gap-1.5 text-xs font-bold text-brand-primary hover:text-brand-deep mb-2 transition cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>{language === "mr" ? "ऑर्डर्स यादीकडे परत" : "Back to Orders"}</span>
            </button>
            <div className="flex items-center gap-3">
              <h1 className="text-2xl sm:text-3xl font-extrabold text-brand-dark tracking-tight">
                {t.orderDetails}
              </h1>
              <span className="font-mono text-sm px-3 py-1 rounded-xl bg-slate-100 font-bold text-slate-700">
                {order?.displayId}
              </span>
            </div>
            <p className="text-xs sm:text-sm text-slate-500 font-medium mt-1">
              {language === "mr"
                ? "रेकॉर्ड केलेली व्हॉईस ऑर्डर आणि संबंधित दुकानाची संपूर्ण माहिती."
                : "Review the voice-transcribed order and associated retail shop information."}
            </p>
          </div>

          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setPrintMenuOpen(true)}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold shadow-2xs transition cursor-pointer"
              title={language === "mr" ? "ऑर्डर प्रिंट करा" : "Print Order"}
            >
              <Printer className="w-4 h-4 text-slate-500" />
              <span>{language === "mr" ? "प्रिंट काढा" : "Print"}</span>
            </button>

            <OrderStatusBadge status={order.status} language={language} />
          </div>
        </div>

        {/* Prominent Recorded Order Voice-to-Text Box */}
        <section className="bg-white rounded-3xl border border-slate-200/80 p-6 sm:p-8 shadow-xs space-y-4">
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 rounded-2xl bg-emerald-100 text-brand-primary flex items-center justify-center font-bold">
              <Mic className="w-6 h-6" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-slate-900">
                {t.recordedTextLabel}
              </h2>
              <span className="text-xs text-slate-400 font-medium">
                Source: Marathi speech-to-text engine (`mr-IN`)
              </span>
            </div>
          </div>

          {/* Big Marathi Speech Text */}
          <div className="p-6 sm:p-8 rounded-2xl bg-emerald-50/50 border border-emerald-100 text-slate-900 text-xl sm:text-2xl font-bold leading-relaxed font-marathi">
            &ldquo;{order?.transcribedText}&rdquo;
          </div>
        </section>

        {/* 3 Information Grid Columns */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {/* Card 1: Shop Information */}
          <div className="bg-white rounded-3xl border border-slate-200/80 p-6 shadow-xs space-y-4">
            <div className="flex items-center gap-3 pb-3 border-b border-slate-100">
              <div className="w-10 h-10 rounded-xl bg-emerald-50 text-brand-primary flex items-center justify-center">
                <Store className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  {language === "mr" ? "दुकानाची माहिती" : "Shop Information"}
                </h3>
              </div>
            </div>

            <div className="space-y-3 text-xs sm:text-sm">
              <div>
                <span className="text-slate-400 block text-[11px] font-bold uppercase">
                  {language === "mr" ? "दुकानाचे नाव" : "Shop Name"}
                </span>
                <strong className="text-slate-900 font-bold block mt-0.5">
                  <BilingualName
                    mr={shop?.name}
                    en={shop?.nameEn}
                    secondaryClassName="text-xs font-normal text-slate-500 ml-1.5"
                  />
                </strong>
              </div>

              <div>
                <span className="text-slate-400 block text-[11px] font-bold uppercase">
                  {language === "mr" ? "गाव" : "Village"}
                </span>
                <span className="text-slate-800 font-bold block mt-0.5">
                  <BilingualName
                    mr={village?.marathiName}
                    en={village?.englishName}
                    secondaryClassName="text-xs font-normal text-slate-500 ml-1.5"
                  />
                </span>
              </div>

              <div>
                <span className="text-slate-400 block text-[11px] font-bold uppercase">
                  {language === "mr" ? "मालक / संपर्क" : "Owner / Mobile"}
                </span>
                <span className="text-slate-800 font-semibold block mt-0.5">
                  <BilingualName
                    mr={shop?.owner}
                    en={shop?.ownerEn}
                    secondaryClassName="text-xs font-normal text-slate-500 ml-1"
                  />
                  {" "}• {shop?.mobile}
                </span>
              </div>

              <div>
                <span className="text-slate-400 block text-[11px] font-bold uppercase">
                  {language === "mr" ? "पत्ता" : "Address"}
                </span>
                <span className="text-slate-600 block mt-0.5">
                  {language === "en" ? (shop?.addressEn || shop?.address) : shop?.address}
                </span>
              </div>
            </div>
          </div>

          {/* Card 2: Salesperson Information */}
          <div className="bg-white rounded-3xl border border-slate-200/80 p-6 shadow-xs space-y-4">
            <div className="flex items-center gap-3 pb-3 border-slate-100 border-b">
              <div className="w-10 h-10 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center">
                <User className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  {language === "mr" ? "सेल्समन माहिती" : "Salesperson Information"}
                </h3>
              </div>
            </div>

            <div className="space-y-3 text-xs sm:text-sm">
              <div>
                <span className="text-slate-400 block text-[11px] font-bold uppercase">
                  {language === "mr" ? "नाव" : "Salesperson Name"}
                </span>
                <strong className="text-slate-900 font-bold block mt-0.5">
                  <BilingualName
                    mr={salesperson?.name}
                    en={salesperson?.nameEn}
                    secondaryClassName="text-xs font-normal text-slate-500 ml-1.5"
                  />
                </strong>
              </div>

              <div>
                <span className="text-slate-400 block text-[11px] font-bold uppercase">
                  {language === "mr" ? "मोबाईल" : "Phone"}
                </span>
                <span className="text-slate-800 font-semibold block mt-0.5">
                  {salesperson?.mobile || "+91 98220 12345"}
                </span>
              </div>

              <div>
                <span className="text-slate-400 block text-[11px] font-bold uppercase">
                  {language === "mr" ? "ई-मेल" : "Email"}
                </span>
                <span className="text-slate-800 font-semibold block mt-0.5">
                  {salesperson?.email || ""}
                </span>
              </div>

              <div>
                <span className="text-slate-400 block text-[11px] font-bold uppercase">
                  {language === "mr" ? "नोंदणी वेळ" : "Timestamp"}
                </span>
                <span className="text-slate-600 font-medium block mt-0.5">
                  {order?.createdAt}
                </span>
              </div>
            </div>
          </div>

          {/* Card 3: Itemized Order List with Bottom-Right Print Tab */}
          <div className="bg-white rounded-3xl border border-slate-200/80 p-6 shadow-xs flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between gap-3 pb-3 border-b border-slate-100">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center">
                    <Package className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-base font-bold text-slate-900">
                      {language === "mr" ? "साहित्य तपशील" : "Order Items"}
                    </h3>
                  </div>
                </div>
                <span className="text-xs font-semibold px-2.5 py-1 rounded-full bg-slate-100 text-slate-600">
                  {order?.items.length || 0} {language === "mr" ? "वस्तू" : "Items"}
                </span>
              </div>

              <div className="divide-y divide-slate-100 text-xs sm:text-sm mt-1">
                {order?.items.map((it, idx) => {
                  const nameMatch = it.name.match(/^(.*?)\s*\((.*?)\)$/);
                  const unitMatch = it.unit.match(/^(.*?)\s*\((.*?)\)$/);

                  return (
                    <div key={idx} className="py-2.5 flex items-center justify-between">
                      <div>
                        <span className="font-bold text-slate-900 block leading-tight">
                          {nameMatch ? (
                            <BilingualName
                              mr={nameMatch[1]}
                              en={nameMatch[2]}
                              secondaryClassName="text-xs font-normal text-slate-500 ml-1.5"
                            />
                          ) : (
                            it.name
                          )}
                        </span>
                      </div>
                      <span className="font-extrabold text-brand-primary px-2.5 py-1 rounded-lg bg-emerald-50">
                        {it.quantity}{" "}
                        {unitMatch ? (
                          <BilingualName
                            mr={unitMatch[1]}
                            en={unitMatch[2]}
                            secondaryClassName="text-[10px] font-normal text-slate-500 ml-1"
                          />
                        ) : (
                          it.unit
                        )}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Bottom Right Print Tab */}
            <div className="pt-4 mt-6 border-t border-slate-100 flex items-center justify-between">
              <span className="text-xs text-slate-400 font-medium">
                {language === "mr" ? "एकूण नग:" : "Total Qty:"}{" "}
                <strong className="text-slate-700">{totalQuantity}</strong>
              </span>

              <button
                type="button"
                onClick={() => setPrintMenuOpen(true)}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-brand-primary hover:bg-brand-deep text-white text-xs font-bold shadow-xs hover:shadow-md transition cursor-pointer active:scale-95"
                title={language === "mr" ? "ऑर्डर पावती प्रिंट करा" : "Print Order Receipt"}
              >
                <Printer className="w-4 h-4" />
                <span>{language === "mr" ? "प्रिंट काढा" : "Print Order"}</span>
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* ========================================================================= */}
      {/* 2. DEDICATED PRINTABLE ORDER RECEIPT / DELIVERY CHALLAN (Print Only)      */}
      {/* ========================================================================= */}
      <div className="hidden print:block font-sans text-slate-900 bg-white p-4 max-w-4xl mx-auto" lang={printLang}>
        {/* CSS rules for printing */}
        <style
          dangerouslySetInnerHTML={{
            __html: `
            @media print {
              @page {
                size: A4 portrait;
                margin: 10mm 12mm 10mm 12mm;
              }
              body {
                -webkit-print-color-adjust: exact !important;
                print-color-adjust: exact !important;
                background-color: #ffffff !important;
              }
            }
          `,
          }}
        />

        {/* Voucher Header with Official Jain Distributor Logo */}
        <div className="border-b-2 border-slate-800 pb-4 mb-4">
          <div className="flex items-start justify-between">
            <div className="flex items-center gap-3.5">
              <img
                src="/images/logo-cropped.png"
                alt="Jain Distributor"
                className="h-16 w-auto object-contain"
              />
              <div>
                <h1 className="text-2xl font-black text-slate-900 tracking-tight leading-none">
                  {P("जैन डिस्ट्रीब्युटर", "JAIN DISTRIBUTOR")}
                </h1>
                <span className="text-xs font-bold text-slate-700 block mt-1">
                  {P("एफएमसीजी व किराणा घाऊक वितरण", "FMCG & Kirana Wholesale Distribution")}
                </span>
                <span className="text-[11px] text-slate-500 block">
                  Station Road, Market Yard, Pandharpur, Dist. Solapur - 413304
                </span>
                <span className="text-[11px] text-slate-500 block">
                  Phone: +91 98220 12345 / 94230 11223 • Email: orders@jaindistributor.in
                </span>
              </div>
            </div>

            <div className="text-right">
              <span className="inline-block px-3 py-1 bg-emerald-100 border border-emerald-300 text-emerald-800 text-xs font-extrabold rounded uppercase tracking-wider mb-1">
                {P("ऑर्डर पावती", "Order Delivery Challan")}
              </span>
              <div className="text-xs font-mono font-bold text-slate-800 mt-1">
                {P("क्रमांक", "No")}: {order?.displayId}
              </div>
              <div className="text-[11px] text-slate-500">
                {P("दिनांक", "Date")}: {order?.createdAt}
              </div>
            </div>
          </div>
        </div>

        {/* 2-Column Info: Customer / Retailer vs Order & Booking */}
        <div className="grid grid-cols-2 gap-4 border border-slate-300 rounded-lg p-3 text-xs mb-4 bg-slate-50/50">
          {/* Customer / Retailer Info */}
          <div className="space-y-1.5 border-r border-slate-200 pr-3">
            <span className="text-[10px] font-black uppercase tracking-wider text-slate-500 block">
              {P("ग्राहक / दुकानाची माहिती", "Customer Details")}
            </span>
            <div className="text-sm font-black text-slate-900">
              {P(shop?.name || shop?.nameEn, shop?.nameEn || shop?.name)}
            </div>
            <div>
              <span className="font-bold text-slate-700">{P("मालक", "Owner")}:</span>{" "}
              {P(shop?.owner || shop?.ownerEn, shop?.ownerEn || shop?.owner)}
            </div>
            <div>
              <span className="font-bold text-slate-700">{P("गाव", "Village")}:</span>{" "}
              {P(village?.marathiName || village?.englishName, village?.englishName || village?.marathiName)}
              {village?.taluka ? `, ${village.taluka}` : ""}
            </div>
            <div>
              <span className="font-bold text-slate-700">{P("मोबाईल", "Phone")}:</span> {shop?.mobile}
            </div>
            <div>
              <span className="font-bold text-slate-700">{P("पत्ता", "Address")}:</span>{" "}
              {P(shop?.address || shop?.addressEn, shop?.addressEn || shop?.address)}
            </div>
          </div>

          {/* Salesperson & Dispatch Info */}
          <div className="space-y-1.5 pl-1">
            <span className="text-[10px] font-black uppercase tracking-wider text-slate-500 block">
              {P("ऑर्डर व वितरण माहिती", "Order & Dispatch Info")}
            </span>
            <div>
              <span className="font-bold text-slate-700">{P("ऑर्डर क्रमांक", "Order No.")}:</span>{" "}
              <span className="font-mono font-bold text-slate-900">{order?.displayId}</span>
            </div>
            <div>
              <span className="font-bold text-slate-700">{P("नोंदणी तारीख", "Booked On")}:</span> {order?.createdAt}
            </div>
            <div>
              <span className="font-bold text-slate-700">{P("सेल्समन", "Booked By")}:</span>{" "}
              {P(salesperson?.name || salesperson?.nameEn, salesperson?.nameEn || salesperson?.name)}
            </div>
            {salesperson?.mobile && (
              <div>
                <span className="font-bold text-slate-700">{P("सेल्समन संपर्क", "Salesperson Phone")}:</span>{" "}
                {salesperson.mobile}
              </div>
            )}
            <div>
              <span className="font-bold text-slate-700">{P("ऑर्डर स्थिती", "Order Status")}:</span>{" "}
              <span className="font-bold text-emerald-700">{statusLabel}</span>
            </div>
          </div>
        </div>

        {/* Order Text Reference */}
        {order?.transcribedText && (
          <div className="p-2.5 rounded border border-emerald-200 bg-emerald-50/60 text-xs mb-4">
            <span className="font-bold text-emerald-900 block text-[11px]">
              {P("मूळ ऑर्डर मजकूर", "Original Order Text")}:
            </span>
            <p className="italic text-slate-800 mt-0.5">
              &ldquo;{order.transcribedText}&rdquo;
            </p>
          </div>
        )}

        {/* Itemized Table */}
        <div className="mb-4">
          <table className="w-full text-xs border-collapse border border-slate-300">
            <thead>
              <tr className="bg-slate-100 text-slate-900 border-b border-slate-300">
                <th className="py-2 px-3 text-center border-r border-slate-300 w-12 font-bold">
                  {P("अ.क्र.", "Sr.")}
                </th>
                <th className="py-2 px-3 text-left border-r border-slate-300 font-bold">
                  {P("साहित्याचे नाव", "Item Description")}
                </th>
                <th className="py-2 px-3 text-center border-r border-slate-300 w-28 font-bold">
                  {P("प्रमाण", "Quantity")}
                </th>
                <th className="py-2 px-3 text-center border-r border-slate-300 w-28 font-bold">
                  {P("एकक", "Unit")}
                </th>
                <th className="py-2 px-3 text-center w-28 font-bold">
                  {P("गोडाऊन तपासणी", "Check")}
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {order?.items.map((it, idx) => {
                const { name, unit } = printedItem(it, printLang);
                return (
                  <tr key={idx} className="hover:bg-slate-50/50">
                    <td className="py-2 px-3 text-center font-bold text-slate-600 border-r border-slate-200">
                      {idx + 1}
                    </td>
                    <td className="py-2 px-3 font-bold text-slate-900 border-r border-slate-200">{name}</td>
                    <td className="py-2 px-3 text-center font-black text-slate-900 border-r border-slate-200 text-sm">
                      {it.quantity}
                    </td>
                    <td className="py-2 px-3 text-center font-semibold text-slate-700 border-r border-slate-200">{unit}</td>
                    <td className="py-2 px-3 text-center">
                      <div className="w-4 h-4 border border-slate-400 rounded-xs mx-auto"></div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot>
              <tr className="bg-slate-100 font-bold border-t-2 border-slate-300">
                <td colSpan={2} className="py-2 px-3 text-right border-r border-slate-300">
                  {P("एकूण वस्तू संख्या", "Total Items")}: {order?.items.length || 0}
                </td>
                <td className="py-2 px-3 text-center border-r border-slate-300 text-sm font-black">
                  {totalQuantity}
                </td>
                <td colSpan={2} className="py-2 px-3 text-slate-500 text-[11px]">
                  {P("(एकूण नग/किलो/लिटर प्रमाण)", "(Total quantity)")}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>

        {/* Footer Note */}
        <div className="mt-8 pt-3 border-t border-slate-200 flex items-center justify-between text-[10px] text-slate-400">
          <span>
            {P(
              "* ही संगणकीय प्रणालीद्वारे तयार केलेली अधिकृत ऑर्डर पावती आहे.",
              "* This is a computer-generated order receipt.",
            )}
          </span>
          <span>
            Jain Distributor, Pandharpur • Technology Partner: Inveon Technologies
          </span>
        </div>
      </div>
    </>
  );
}