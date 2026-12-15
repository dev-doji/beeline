import type { Metadata, Viewport } from "next";
import "./globals.css";
import "./slick.css";
import "./flat.css";



export const metadata: Metadata = {
  title: "Beeline · Solana exit monitoring",
  description:
    "Monitor Solana holdings, review liquidity and preview exits into USDC.",
};

export const viewport: Viewport = { themeColor: "#f7f7fa", width: "device-width", initialScale: 1 };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <head>
        {/* Loaded by the browser (not at build time), so builds never depend on a font download. */}
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
        {/* eslint-disable-next-line @next/next/no-page-custom-font */}
        <link
          rel="stylesheet"
          href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=JetBrains+Mono:wght@400;600&family=Plus+Jakarta+Sans:wght@600;700;800&family=Space+Grotesk:wght@400;500;600;700&display=swap"
        />
      </head>
      <body>

        <main>{children}</main>
      </body>
    </html>
  );
}
