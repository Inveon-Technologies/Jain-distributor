import type { Metadata } from "next";
import "./globals.css";
import { AppProvider } from "@/context/AppContext";
import localFont from "next/font/local";

// Fonts ship with the app (app/fonts, SIL Open Font License) and are served from this site, preloaded
// with the page's CSS: the first screen no longer waits on requests to Google, and the build no
// longer downloads them (next/font/google failed the build when Google's answer changed format).
const jakarta = localFont({
  src: "./fonts/PlusJakartaSans-latin.woff2",
  weight: "200 800",
  display: "swap",
  variable: "--font-jakarta",
});
const devanagari = localFont({
  src: "./fonts/NotoSansDevanagari-devanagari.woff2",
  weight: "100 900",
  display: "swap",
  variable: "--font-devanagari",
});

export const metadata: Metadata = {
  title: "Jain Distributor, Pandharpur - Sales Field Management System",
  description: "Field order collection and distribution operations management system for Jain Distributor, Pandharpur. Powered by Inveon Technologies.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={`${jakarta.variable} ${devanagari.variable}`}>
      <body className="min-h-screen antialiased bg-[#f7faf8] text-slate-800">
        <AppProvider>{children}</AppProvider>
      </body>
    </html>
  );
}
