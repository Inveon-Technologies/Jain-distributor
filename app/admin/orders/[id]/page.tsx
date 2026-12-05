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
import { PrintTicks } from "@/components/admin/PrintTicks";
import { autoMarathiItemName, autoMarathiUnit } from "@/utils/itemName";
import {
  ArrowLeft,
  Store,
  User,
  Mic,
  Package,
  Printer,
} from "lucide-react";

type PrintLang = "mr" | "en";

/** Rows on the printed order form; blank rows fill the table up to this, like the paper form. */
const PRINT_MIN_ROWS = 22;

function CheckBox() {
  return <span className="inline-block w-3 h-3 border border-black align-middle" />;
}

const DEVANAGARI = /[\u0900-\u097F]/;

/**
 * Item name and unit for the printed receipt. Lines are stored as "मराठी (English)" or, for Item
 * Master lines, as the Marathi/spoken name plus the master's English name.
 * Lines without a Marathi name get one made from the English name (utils/itemName.ts).
 */
function printedItem(it: OrderItem, lang: PrintLang): { name: string; unit: string } {
  const nameMatch = it.name.match(/^(.*?)\s*\((.*?)\)$/);
  const unitMatch = it.unit.match(/^(.*?)\s*\((.*?)\)$/);
  const mrName = nameMatch ? nameMatch[1] : it.name;
  const enName = it.itemName || (nameMatch ? nameMatch[2] : it.name);
  if (lang === "en") return { name: enName, unit: unitMatch ? unitMatch[2] : it.unit };
  const mrUnit = unitMatch ? unitMatch[1] : it.unit;
  return {
    name: DEVANAGARI.test(mrName) ? mrName : autoMarathiItemName(enName),
    unit: autoMarathiUnit(mrUnit),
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
  const { language, orders, shops, villages, salespersons, recordOrderPrint } = useApp();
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

  const handlePrint = (lang: PrintLang) => {
    setPrintLang(lang);
    setPrintMenuOpen(false);
    // Count the print for the ticks in the order list; a failed count must not block printing.
    recordOrderPrint(orderId, lang)
      .then((updated) => {
        if (!contextOrder) setFetchedOrder(updated);
      })
      .catch(() => {});
    // Let React render the receipt in the chosen language before the print dialog opens.
    if (typeof window !== "undefined") setTimeout(() => window.print(), 50);
  };

  /** Marathi print shows "मराठी (English)" like the paper form; English print shows English. */
  const B = (mrText: string | null | undefined, enText: string | null | undefined) => {
    const mr = mrText?.trim() || "";
    const en = enText?.trim() || "";
    if (printLang === "en") return en || mr;
    if (mr && en && mr !== en) return `${mr} (${en})`;
    return mr || en;
  };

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
              <PrintTicks count={order.printCount} language={language} />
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
                  const shown = printedItem(it, language);
                  const english = printedItem(it, "en");
                  return (
                    <div key={idx} className="py-2.5 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <span className="font-bold text-slate-900 block leading-tight">{shown.name}</span>
                        {language === "mr" && english.name !== shown.name && (
                          <span className="text-xs font-normal text-slate-500 block">{english.name}</span>
                        )}
                      </div>
                      <span className="font-extrabold text-brand-primary px-2.5 py-1 rounded-lg bg-emerald-50 shrink-0">
                        {it.quantity} {shown.unit}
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
      {/* 2. PRINTABLE ORDER FORM (Print Only), laid out like the client's paper form */}
      {/* ========================================================================= */}
      <div className="hidden print:block text-black bg-white max-w-4xl mx-auto text-[13px] leading-snug" lang={printLang}>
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

        {/* Header: logo, company name, tagline and phones */}
        <div className="relative text-center pb-1">
          <img
            src="/images/logo-cropped.png"
            alt="Jain Distributor"
            className="absolute left-0 top-0 h-12 w-auto object-contain"
          />
          <h1 className="text-lg font-bold tracking-wide">JAIN DISTRIBUTOR</h1>
          <p className="text-[15px]">FMCG &amp; Wholesale Distribution Phone: +91 9822012345 / 9423011223</p>
        </div>
        <div className="flex items-center justify-between font-bold text-sm mt-1 mb-3">
          <span>Date: {order.createdAt}</span>
          <span>No.: {order.displayId}</span>
        </div>

        {/* Customer details and booking info */}
        <div className="grid grid-cols-2 border border-black mb-3">
          <div className="p-2 border-r border-black space-y-0.5">
            <div>ग्राहक / दुकानदाराची माहिती (CUSTOMER DETAILS)</div>
            <div>{B(shop?.owner || shop?.name, shop?.ownerEn || shop?.nameEn)}</div>
            <div>
              गाव (Village): {B(village?.marathiName, village?.englishName)}
              {village?.taluka ? `, ${village.taluka}` : ""}
            </div>
            <div>मोबाईल (Phone): {shop?.mobile} / WP No.</div>
            <div>पत्ता (Address): {B(shop?.address, shop?.addressEn)}</div>
          </div>
          <div className="p-2 flex flex-col justify-center space-y-0.5">
            <div>नोंदणी तारीख: {order.createdAt}</div>
            <div className="font-bold">
              सेल्समन (Booked by): {B(salesperson?.name, salesperson?.nameEn)}
            </div>
          </div>
        </div>

        {/* Picker, cross check and call */}
        <div className="grid grid-cols-[2fr_2fr_1.3fr] border border-black mb-4 text-sm">
          <div className="px-2 py-2 border-r border-black flex items-end">
            माल काढणारा: <span className="flex-1 border-b border-black ml-1 mb-1" />
          </div>
          <div className="px-2 py-2 border-r border-black flex items-end">
            क्रॉस चेक: <span className="flex-1 border-b border-black ml-1 mb-1" />
          </div>
          <div className="px-2 py-1">
            <div>Call : Yes / No</div>
            <div className="flex items-end">
              Time: <span className="flex-1 border-b border-black ml-1 mb-1" />
            </div>
          </div>
        </div>

        {/* Items table */}
        <h2 className="text-sm font-bold mb-1">ऑर्डरमधील वस्तू (ORDER ITEMS)</h2>
        <table className="w-full border-collapse border border-black">
          <thead>
            <tr>
              <th className="border border-black px-1 py-0.5 w-12 font-normal">Sr.<br />No</th>
              <th className="border border-black px-1 py-0.5 font-normal">Item Description</th>
              <th className="border border-black px-1 py-0.5 w-24 font-normal">माल काढला</th>
              <th className="border border-black px-1 py-0.5 w-20 font-normal">Quantity</th>
              <th className="border border-black px-1 py-0.5 w-16 font-normal">Unit</th>
              <th className="border border-black px-1 py-0.5 w-16 font-normal">गोडाउन<br />तपासणी</th>
            </tr>
          </thead>
          <tbody>
            {order.items.map((it, idx) => {
              const { name, unit } = printedItem(it, printLang);
              return (
                <tr key={idx} className="h-[24px]">
                  <td className="border border-black px-1 text-center">{idx + 1}</td>
                  <td className="border border-black px-2 font-bold">{name}</td>
                  <td className="border border-black text-center"><CheckBox /></td>
                  <td className="border border-black text-center">{it.quantity}</td>
                  <td className="border border-black text-center">{unit}</td>
                  <td className="border border-black text-center"><CheckBox /></td>
                </tr>
              );
            })}
            {Array.from({ length: Math.max(0, PRINT_MIN_ROWS - order.items.length) }).map((_, i) => (
              <tr key={`blank-${i}`} className="h-[24px]">
                {Array.from({ length: 6 }).map((__, c) => (
                  <td key={c} className="border border-black" />
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        <div className="grid grid-cols-2 border border-t-0 border-black text-base font-bold">
          <div className="px-2 py-3 border-r border-black text-center">
            एकूण वस्तू संख्या (Total Items): {order.items.length}
          </div>
          <div className="px-2 py-3 text-center">एकूण प्रमाण: {totalQuantity}</div>
        </div>

        {/* Note and signature */}
        <p className="text-[10px] mt-4">• कृपया ऑर्डरमधील वस्तू व प्रमाण तपासून घ्यावे.</p>
        <div className="text-right text-sm mt-6 pr-4">Signature</div>
      </div>
    </>
  );
}