import type React from "react";
import type { Metadata, Viewport } from "next";
import { GeistSans } from "geist/font/sans";
import { GeistMono } from "geist/font/mono";
import { AppWrapper } from "@/components/app-wrapper";
import { SplashScreen } from "@/components/omnidrop/splash-screen";
import "./globals.css";

export const metadata: Metadata = {
  title: "OmniDrop π — Hyperlocal delivery and errands on Pi Network",
  description:
    "Hyperlocal delivery, quick commerce and errands from local stores in the Pi Network ecosystem. Founding pilot in Mar del Plata, Argentina; more cities under evaluation, only where Pi payments are allowed.",
  icons: {
    icon: "/logo-omnidrop.png",
    apple: "/logo-omnidrop.png",
  },
};

/**
 * Before first paint: if the splash was already shown in this session (same
 * key as components/omnidrop/splash-screen.tsx), hide it with no flash, unless
 * it has to wait for the final screen (lib/omnidrop/brand-cover.ts).
 */
const SPLASH_BOOT_SCRIPT =
  'try{if(sessionStorage.getItem("omnidrop_splash_seen"))document.documentElement.setAttribute("data-splash-seen","1")}catch(e){}';

/** The Android apps, and the two addresses they open in Pi Browser: the logo waits (data-brand-hold). */
const BRAND_HOLD_SCRIPT =
  'try{if(/^\\/(merchant|rider)?\\/?$/.test(location.pathname)&&(/\\bOmniDropAndroid\\//.test(navigator.userAgent)||/[?&](handoff|link)=/.test(location.search)))document.documentElement.setAttribute("data-brand-hold","1")}catch(e){}';

/** Pi Browser: the account goes first, also in the page as the server sends it (components/auth-loading-screen.tsx). */
const PI_BROWSER_SCRIPT =
  'if(/PiBrowser/i.test(navigator.userAgent))document.documentElement.setAttribute("data-pi-browser","1");';

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  // Immersive top on phones: content can draw under the status bar / notch;
  // headers add the safe-area inset themselves.
  viewportFit: "cover",
  themeColor: "#143d2b",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="bg-background" suppressHydrationWarning>
      <head>
        <style>{`
html {
  font-family: ${GeistSans.style.fontFamily};
  --font-sans: ${GeistSans.variable};
  --font-mono: ${GeistMono.variable};
}
html[data-splash-seen]:not([data-brand-hold]) .omni-splash {
  display: none;
}
html[data-brand-hold] {
  background: #0D2B24;
}
/* Two names, so leaving starts again from the beginning when the logo was still waiting. */
${["omni-splash-out", "omni-splash-max"].map((name) => `@keyframes ${name} {
  from { pointer-events: none; }
  to { opacity: 0; visibility: hidden; pointer-events: none; }
}`).join("\n")}
@keyframes omni-late {
  from { opacity: 0; visibility: hidden; }
}
        `}</style>
        <script dangerouslySetInnerHTML={{ __html: BRAND_HOLD_SCRIPT + SPLASH_BOOT_SCRIPT + PI_BROWSER_SCRIPT }} />
      </head>
      <body>
        <SplashScreen />
        <AppWrapper>{children}</AppWrapper>
      </body>
    </html>
  );
}
