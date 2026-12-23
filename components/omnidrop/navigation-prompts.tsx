"use client";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useOmniNavigation } from "@/contexts/omnidrop-navigation-context";
import { useTranslation } from "@/lib/i18n";

/**
 * NAV-3/NAV-4: the two questions of Back in Customer and Merchant. Leaving
 * OmniDrop from the root with work in progress (`exitText` says which), and
 * leaving a page with unsaved changes. Closing a question changes nothing.
 */
export function NavigationPrompts({ exitText }: { exitText: string }) {
  const nav = useOmniNavigation();
  const { t } = useTranslation();
  return (
    <>
      <Dialog open={nav.exitPrompt} onOpenChange={(open) => !open && nav.stay()}>
        <DialogContent showCloseButton={false}>
          <DialogHeader>
            <DialogTitle>{t("nav.exitTitle")}</DialogTitle>
            <DialogDescription>{exitText}</DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-2">
            <Button type="button" className="min-h-11" onClick={nav.stay}>{t("nav.exitStay")}</Button>
            <Button type="button" className="min-h-11" variant="outline" onClick={nav.leave}>{t("nav.exitLeave")}</Button>
          </div>
        </DialogContent>
      </Dialog>
      <Dialog open={nav.holdPrompt === "ask"} onOpenChange={(open) => !open && nav.keep()}>
        <DialogContent showCloseButton={false} aria-describedby={undefined}>
          <DialogTitle>{t("nav.unsavedTitle")}</DialogTitle>
          <div className="flex flex-col gap-2">
            <Button type="button" className="min-h-11" onClick={nav.keep}>{t("nav.unsavedKeep")}</Button>
            <Button type="button" className="min-h-11" variant="outline" onClick={nav.discard}>{t("nav.unsavedDiscard")}</Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
