"use client";

import { useEffect, useState } from "react";
import { Globe } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { LanguageList } from "@/components/omnidrop/language-selector";
import { LINK_PARAM } from "@/components/omnidrop/native-entry";
import { HANDOFF_PARAM } from "@/lib/omnidrop/native-app";
import { LANGUAGE_OPTIONS, useTranslation, type Language } from "@/lib/i18n";
import { isFirstVisit } from "@/lib/i18n/resolve";

/**
 * First visit that went straight in with Pi (the demo button of the welcome
 * screen already keeps its language): choose one before starting. The app
 * already speaks the phone's language, offered as one tap. Any choice is
 * saved, so it shows once. Not a history screen: it opens without a tap, and
 * Chromium would skip its entry.
 */
export function LanguageWelcome() {
  const { locale, setLanguage, status, t } = useTranslation();
  const [asking, setAsking] = useState(false);
  // Not over the code question or the payment of the Android app: it asks on the next visit.
  useEffect(() => {
    const address = new URLSearchParams(window.location.search);
    setAsking(isFirstVisit() && !address.has(LINK_PARAM) && !address.has(HANDOFF_PARAM));
  }, []);

  if (!asking || status === "loading") return null;
  const choose = (id: Language) => {
    setLanguage(id);
    setAsking(false);
  };
  const native = LANGUAGE_OPTIONS.find((option) => option.id === locale)?.native ?? "English";
  return (
    <Dialog open onOpenChange={(open) => !open && choose(locale)}>
      <DialogContent
        showCloseButton={false}
        aria-describedby={undefined}
        // A stray tap outside does not choose a language.
        onInteractOutside={(event) => event.preventDefault()}
        className="max-h-[85dvh] min-w-0 grid-rows-[auto_auto_auto_minmax(0,1fr)] gap-3 overflow-hidden p-4"
      >
        <DialogTitle className="flex items-center gap-2 text-pi-violet-700">
          <Globe className="size-5 shrink-0" aria-hidden="true" />
          {t("picker.welcomeTitle")}
        </DialogTitle>
        <Button
          type="button"
          onClick={() => choose(locale)}
          className="h-auto min-h-12 w-full whitespace-normal bg-pi-violet-700 text-base font-bold text-white hover:bg-pi-violet-600"
        >
          {t("picker.welcomeContinue", { language: native })}
        </Button>
        <LanguageList t={t} selected={locale} onPick={choose} />
      </DialogContent>
    </Dialog>
  );
}
