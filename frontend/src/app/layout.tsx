import type { Metadata } from "next";
import { Inter } from "next/font/google";
import "./globals.css";

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-sans",
  display: "swap",
});

export const metadata: Metadata = {
  title: "GrowEasy — AI-Powered CRM CSV Importer",
  description:
    "Intelligently import leads from any CSV format into GrowEasy CRM using Gemini AI. Supports Facebook Ads, Google Ads, Excel, real estate CRM exports, and more.",
  keywords: ["CRM", "CSV importer", "lead management", "AI", "GrowEasy"],
  authors: [{ name: "GrowEasy" }],
  robots: "noindex, nofollow",
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className={inter.variable} suppressHydrationWarning>
      <body>{children}</body>
    </html>
  );
}
