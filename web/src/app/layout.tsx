import type { Metadata } from "next";
import { Anek_Bangla } from "next/font/google";
import localFont from "next/font/local";
import { SITE } from "@/lib/api";
import "./globals.css";

const anek = Anek_Bangla({ variable: "--font-anek", subsets: ["latin"], axes: ["wdth"] });
// Every price needs ৳. This file holds only that sign, so pages without Bangla text skip the full Bangla font.
const taka = localFont({
  src: "./taka.woff2",
  variable: "--font-taka",
  weight: "400 800",
  adjustFontFallback: false,
  declarations: [{ prop: "unicode-range", value: "U+09F3" }],
});

export const metadata: Metadata = {
  metadataBase: new URL(SITE),
  title: { default: "Poshlover | Fashion and beauty in Bangladesh", template: "%s | Poshlover" },
  description: "Shop kurtis, panjabis, sarees, makeup and skincare. Cash on delivery across Bangladesh.",
  openGraph: { siteName: "Poshlover", type: "website", locale: "en_BD" },
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${anek.variable} ${taka.variable} antialiased`}>
      <body className="flex min-h-dvh flex-col">{children}</body>
    </html>
  );
}
