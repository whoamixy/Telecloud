import type { Metadata, Viewport } from "next";
import Script from "next/script";
import type { ReactNode } from "react";
import "./globals.css";

export const metadata: Metadata = {
  title: "Personal Music Cloud",
  description: "A private, premium music library stored in your own Telegram channel.",
  robots: { index: false, follow: false },
  appleWebApp: { capable: true, statusBarStyle: "black-translucent", title: "Music Cloud" },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  viewportFit: "cover",
  themeColor: "#050505",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" data-theme="obsidian">
      <head>
        <Script src="https://telegram.org/js/telegram-web-app.js" strategy="beforeInteractive" />
        {/* E3: resolve the saved theme before first paint — no flash of the wrong theme. */}
        <script
          dangerouslySetInnerHTML={{
            __html: `(function(){try{var s="obsidian";var p=localStorage.getItem("pmc_theme");var tg=window.Telegram&&window.Telegram.WebApp&&window.Telegram.WebApp.themeParams;if(p&&p!=="auto"){s=p;}else if(tg&&typeof tg.is_dark==="boolean"){s=tg.is_dark?"obsidian":"light";}else if(window.matchMedia&&window.matchMedia("(prefers-color-scheme: dark)").matches){s="obsidian";}else{s="light";}document.documentElement.setAttribute("data-theme",s);}catch(e){document.documentElement.setAttribute("data-theme","obsidian");}})();`,
          }}
        />
      </head>
      <body>{children}</body>
    </html>
  );
}
