"use client";

import { useState } from "react";
import { Check, ChevronDown, Globe, X } from "lucide-react";
import { Dialog, DialogClose, DialogContent, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { LANGUAGE_OPTIONS, useTranslation, type Language } from "@/lib/i18n";
import { attributes } from "@/lib/i18n/languages";
import { useOmniNavigation } from "@/contexts/omnidrop-navigation-context";

function normalize(text: string) {
  return text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
}

/** Search box and the 51 languages (the selector's dialog and the first-visit welcome). */
export function LanguageList({ selected, onPick, t }: {
  selected: Language;
  onPick: (id: Language) => void;
  t: (key: string) => string;
}) {
  const [query, setQuery] = useState("");
  const matches = LANGUAGE_OPTIONS.filter(o =>
    normalize([o.id, o.native, o.english].join(" ")).includes(normalize(query.trim())));
  return (
    <>
      <input type="search" dir="auto" aria-label={t("picker.search")} placeholder={t("picker.search")}
        value={query} onChange={event => setQuery(event.target.value)}
        className="min-h-[44px] w-full min-w-0 rounded-xl border bg-background px-3 text-base" />
      <div className="max-h-[min(70dvh,480px)] min-h-0 min-w-0 overflow-y-auto overscroll-contain">
        {!matches.length && <p role="status" className="p-3 text-sm">{t("picker.empty")}</p>}
        {matches.map(option => (
          <button key={option.id} data-locale={option.id} type="button" dir="ltr" aria-pressed={selected === option.id}
            onClick={() => onPick(option.id)}
            className="flex min-h-[44px] w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-sm hover:bg-secondary aria-pressed:bg-primary aria-pressed:text-primary-foreground">
            <bdi dir="ltr" className="w-12 shrink-0 text-xs font-bold">{option.short}</bdi>
            <bdi lang={attributes(option.id).lang} className="min-w-0 flex-1 break-words text-left">{option.native}</bdi>
            {selected === option.id && <Check aria-hidden size={18} />}
          </button>
        ))}
      </div>
    </>
  );
}

/**
 * `compact`: globe and code pill (Customer Home, next to the cart; sign-in).
 * `screen` (Rider, Customer, Merchant): the dialog is one more screen of the navigation stack,
 * so Android Back closes only the dialog, not the sheet under it.
 */
export function LanguageSelector({ compact = false, screen }: { compact?: boolean; screen?: string }) {
  const { locale, setLanguage, status, t } = useTranslation();
  const nav = useOmniNavigation();
  const [localOpen, setLocalOpen] = useState(false);
  const open = screen ? nav.top === screen : localOpen;
  const setOpen = (value: boolean) => {
    if (!screen) setLocalOpen(value);
    else if (value) nav.open(screen);
    else nav.close(screen);
  };
  const selected = LANGUAGE_OPTIONS.find(o => o.id === locale) ?? LANGUAGE_OPTIONS[0];
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <button
          type="button"
          data-language={locale}
          aria-busy={status === "loading"}
          aria-label={t("header.language") + " · " + selected.native}
          title={selected.native}
          className={compact
            ? "inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center gap-1 rounded-full border border-white/30 px-2 text-[11px] font-bold"
            : "flex min-h-[44px] w-full items-center justify-between gap-2 rounded-xl border px-3 text-sm font-semibold"}
        >
          {compact ? <><Globe aria-hidden size={14} /><bdi dir="ltr">{selected.short}</bdi></> : <><bdi>{selected.native}</bdi><ChevronDown aria-hidden size={16} /></>}
          {status === "error" && <span aria-label={t("picker.failure")}>!</span>}
        </button>
      </DialogTrigger>
      <DialogContent showCloseButton={false} aria-describedby={undefined}
        className="max-h-[90dvh] min-w-0 grid-rows-[auto_auto_auto_minmax(0,1fr)] gap-2 overflow-hidden p-4 pb-[max(1rem,var(--omni-bottom-safe))]">
        <div className="flex items-center justify-between gap-2">
          <DialogTitle>{t("header.language")}</DialogTitle>
          <DialogClose aria-label={t("picker.close")} className="grid size-[44px] shrink-0 place-items-center rounded-full hover:bg-secondary">
            <X aria-hidden size={20} />
          </DialogClose>
        </div>
        <div>
          {status === "error" && <button type="button" className="min-h-[44px] underline" onClick={() => setLanguage(locale)}>{t("picker.failure")}</button>}
        </div>
        <LanguageList t={t} selected={locale} onPick={id => { setLanguage(id); setOpen(false); }} />
      </DialogContent>
    </Dialog>
  );
}
