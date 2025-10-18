import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Hyperliquid Paper Trading",
  description:
    "Live Hyperliquid market data with a full-featured paper trading simulator running entirely in the browser.",
  openGraph: {
    title: "Hyperliquid Paper Trading Dashboard",
    description:
      "Monitor live Hyperliquid pricing and manage simulated perp positions with configurable leverage.",
  },
  twitter: {
    card: "summary_large_image",
    title: "Hyperliquid Paper Trading",
    description:
      "Spin up a sandbox account that streams live Hyperliquid markets and executes simulated orders instantly.",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body
        className={`${geistSans.variable} ${geistMono.variable} antialiased`}
      >
        {children}
      </body>
    </html>
  );
}
