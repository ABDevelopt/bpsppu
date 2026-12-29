import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import type { ReactNode } from "react";
import "./globals.css";

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  interactiveWidget: "resizes-content",
};

const inter = localFont({
  src: "./fonts/inter-latin.woff2",
  weight: "100 900",
  style: "normal",
  variable: "--font-inter",
  display: "swap",
});

export const metadata: Metadata = {
  metadataBase: new URL(
    process.env.NEXT_PUBLIC_SITE_URL || "https://bpsppu.com"
  ),
  title: "BPS Kabupaten Penajam Paser Utara | Portal Data Resmi",
  description:
    "Portal data statistik resmi Kabupaten Penajam Paser Utara (Domain 6409), pencarian instan Allstats Desk, indikator strategis daerah, dan layanan Halo BPSPPU.",
  openGraph: {
    title: "BPS Kabupaten Penajam Paser Utara | Portal Data Resmi",
    description:
      "Indikator strategis daerah, tren tahunan, dan pencarian data resmi Kabupaten Penajam Paser Utara di Allstats Desk.",
    type: "website",
    locale: "id_ID",
  },
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html
      lang="id"
      data-theme="light"
      className={inter.variable}
      suppressHydrationWarning
    >
      <body>{children}</body>
    </html>
  );
}
