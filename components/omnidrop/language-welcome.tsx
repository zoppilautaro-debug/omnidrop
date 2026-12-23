"use client";

import { useEffect, useState } from "react";
import { Globe } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { LanguageList } from "@/components/omnidrop/language-selector";
import { LANGUAGE_OPTIONS, useTranslation, type Language } from "@/lib/i18n";
import { attributes, detectLanguage } from "@/lib/i18n/languages";
import { dictionaries } from "@/lib/i18n/loaders";
import en from "@/lib/i18n/locales/en";
import { isFirstVisit, translate, type TranslationMap } from "@/lib/i18n/resolve";

/**
 * First visit in this browser (no saved language): choose one before starting.
 * It speaks the phone's language, offered as one tap. Any choice is saved, so
 * it shows once. Not a history screen: it opens without a tap, and Chromium
 * would skip its entry.
 */
export function LanguageWelcome() {
  const { setLanguage } = useTranslation();
  const [suggested, setSuggested] = useState<Language | null>(null);
  const [texts, setTexts] = useState<TranslationMap>(en);

  useEffect(() => {
    if (!isFirstVisit()) return;
    let active = true;
    const id = detectLanguage(navigator.languages ?? [navigator.language]) ?? "en";
    void dictionaries
      .session()(id, (map) => {
        if (active) setTexts(map);
      })
      .catch(() => undefined) // The English texts stay.
      .finally(() => {
        // The account screen's selector may have been used meanwhile.
        if (active && isFirstVisit()) setSuggested(id);
      });
    return () => {
      active = false;
    };
  }, []);

  if (!suggested) return null;
  const t = (key: string) => translate(texts, en, key);
  const choose = (id: Language) => {
    setLanguage(id);
    setSuggested(null);
  };
  const native = LANGUAGE_OPTIONS.find((option) => option.id === suggested)?.native ?? "English";
  const { lang, dir } = attributes(suggested);
  return (
    <Dialog open onOpenChange={(open) => !open && choose(suggested)}>
      <DialogContent
        showCloseButton={false}
        aria-describedby={undefined}
        // A stray tap outside does not choose a language.
        onInteractOutside={(event) => event.preventDefault()}
        className="max-h-[85dvh] min-w-0 grid-rows-[auto_auto_auto_minmax(0,1fr)] gap-3 overflow-hidden p-4"
      >
        <DialogTitle lang={lang} dir={dir} className="flex items-center gap-2 text-pi-violet-700">
          <Globe className="size-5 shrink-0" aria-hidden="true" />
          {t("picker.welcomeTitle")}
        </DialogTitle>
        <Button
          type="button"
          lang={lang}
          dir={dir}
          onClick={() => choose(suggested)}
          className="h-auto min-h-12 w-full whitespace-normal bg-pi-violet-700 text-base font-bold text-white hover:bg-pi-violet-600"
        >
          {t("picker.welcomeContinue").replace("{language}", native)}
        </Button>
        <LanguageList t={t} selected={suggested} onPick={choose} />
      </DialogContent>
    </Dialog>
  );
}
