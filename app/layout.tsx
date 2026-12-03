import type { Metadata } from "next";
import "./globals.css";
import { AppProvider } from "@/context/AppContext";
import { Noto_Sans_Devanagari, Plus_Jakarta_Sans } from "next/font/google";

// Fonts are downloaded at build time and served from this site with the page's own CSS, so the
// first screen no longer waits on a chain of requests to Google (CSS @import -> font CSS -> files).
const jakarta = Plus_Jakarta_Sans({ subsets: ["latin"], display: "swap", variable: "--font-jakarta" });
const devanagari = Noto_Sans_Devanagari({
  subsets: ["devanagari"],
  weight: ["400", "500", "600", "700", "800"],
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
