"use client";

import { useEffect, useRef } from "react";
import { ArrowLeft } from "lucide-react";
import { useOmniNavigation } from "@/contexts/omnidrop-navigation-context";
import { useTranslation } from "@/lib/i18n";

/**
 * NAV-1: the app's back button (48 px, #154036, white arrow). It renders only
 * when the open screen has a previous screen in its flow: never on the map,
 * over Start shift, on Customer Home or on the Merchant's first section.
 * "header" goes in a sub-screen's header; "floating" goes last in a long sheet
 * and shows bottom-left only while the header button is scrolled out of view,
 * so the two are never on screen together.
 */
export function OmniBackButton({ variant = "header" }: { variant?: "header" | "floating" }) {
  const { canGoBack, back, headerBackVisible, trackHeaderBack } = useOmniNavigation();
  const { t } = useTranslation();
  const ref = useRef<HTMLButtonElement>(null);
  const header = variant === "header";

  useEffect(() => {
    const node = ref.current;
    if (!header || !node) return;
    let shown = true;
    trackHeaderBack(1);
    // Measured against the sheet's own scroll area, not its slide-in animation.
    const observer =
      typeof IntersectionObserver === "undefined"
        ? null
        : new IntersectionObserver(
            ([entry]) => {
              if (!entry || entry.isIntersecting === shown) return;
              shown = entry.isIntersecting;
              trackHeaderBack(shown ? 1 : -1);
            },
            { root: node.closest('[data-slot="sheet-content"]') },
          );
    observer?.observe(node);
    return () => {
      observer?.disconnect();
      if (shown) trackHeaderBack(-1);
    };
  }, [header, canGoBack, trackHeaderBack]);

  if (!canGoBack || (!header && headerBackVisible)) return null;
  return (
    <button
      ref={ref}
      type="button"
      onClick={back}
      aria-label={t("nav.back")}
      className={`flex size-12 shrink-0 touch-manipulation select-none items-center justify-center rounded-full bg-[#154036] text-white shadow-md shadow-black/25 transition-transform duration-75 active:scale-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#154036] dark:focus-visible:outline-white ${
        header ? "" : "sticky bottom-[calc(1rem+var(--omni-bottom-safe))] z-10 my-3 ms-4 self-start"
      }`}
    >
      <ArrowLeft className="size-6 rtl:-scale-x-100" strokeWidth={2.5} aria-hidden="true" />
    </button>
  );
}
