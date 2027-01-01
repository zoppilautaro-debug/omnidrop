"use client";

import { useState } from "react";
import { BellRing } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { useTranslation } from "@/lib/i18n";
import { ANDROID_APPS } from "@/lib/omnidrop/android-apps";
import {
  confirmXiaomiSettings,
  openAlertSetting,
  setUpAlertsLater,
  useAlertSetup,
  XIAOMI_SETTINGS,
  type AlertSetting,
} from "@/lib/omnidrop/native-alerts";
import { nativeRole } from "@/lib/omnidrop/native-app";

/**
 * v1.5.1: what the phone must allow for the alarm to be heard while it is locked. Each button opens that setting, and
 * the list is checked again when the person is back: what is done leaves it, and with nothing left it closes.
 */
function SetupDialog({ text, onClose }: { text: string; onClose: () => void }) {
  const { t } = useTranslation();
  const { phone, missing, unconfirmed } = useAlertSetup();
  const app = ANDROID_APPS[nativeRole() ?? "customer"].name;
  const row = (item: AlertSetting) => (
    <li key={item} className="flex items-center gap-3 rounded-xl border border-border p-3">
      <span className="min-w-0 flex-1 text-sm font-semibold">
        {t(item === "notifications" ? "ui.riderHubSheets.notifications" : `alerts.${item}`)}
      </span>
      <Button
        type="button"
        onClick={() => openAlertSetting(item)}
        className="min-h-11 shrink-0 bg-pi-violet-700 font-bold text-white hover:bg-pi-violet-600"
      >
        {t("alerts.turnOn")}
      </Button>
    </li>
  );
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        showCloseButton={false}
        // Android's Back is a "Not now"; a stray tap outside is not.
        data-back-first=""
        onInteractOutside={(event) => event.preventDefault()}
        className="max-h-[85dvh] gap-3 overflow-y-auto p-4"
      >
        <DialogTitle className="flex items-center gap-2 text-pi-violet-700">
          <BellRing className="size-5 shrink-0" aria-hidden="true" />
          {t("alerts.title", { app })}
        </DialogTitle>
        <DialogDescription>{text}</DialogDescription>
        {missing.length > 0 && <ul className="flex flex-col gap-2">{missing.map(row)}</ul>}
        {phone?.maker === "samsung" && missing.includes("battery") && (
          <p className="text-sm text-muted-foreground">{t("alerts.samsung", { app })}</p>
        )}
        {unconfirmed && (
          <>
            <p className="text-sm text-muted-foreground">{t("alerts.xiaomi")}</p>
            <ul className="flex flex-col gap-2">{XIAOMI_SETTINGS.map(row)}</ul>
            <Button type="button" variant="outline" onClick={confirmXiaomiSettings} className="min-h-11">
              {t("alerts.confirm")}
            </Button>
          </>
        )}
        <button type="button" onClick={onClose} className="min-h-11 text-sm text-muted-foreground underline">
          {t("ui.riderView.notNow")}
        </button>
      </DialogContent>
    </Dialog>
  );
}

/** OmniRider and OmniStore: as soon as the person is in its panel, never before. */
export function AlertSetup() {
  const { t } = useTranslation();
  const { incomplete, later } = useAlertSetup();
  if (!incomplete || later) return null;
  return <SetupDialog text={t("alerts.why")} onClose={setUpAlertsLater} />;
}

/** OmniDrop: one line where the customer follows an order; it never covers a purchase. `always`: also after "Not now". */
export function AlertSetupNotice({ always = false }: { always?: boolean }) {
  const { t } = useTranslation();
  const { incomplete, later } = useAlertSetup();
  const [open, setOpen] = useState(false);
  if (!incomplete || (later && !always)) return null;
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="flex min-h-11 w-full items-center gap-3 rounded-xl bg-pi-violet-100 px-4 py-3 text-start text-sm text-pi-violet-700"
      >
        <BellRing className="size-5 shrink-0" aria-hidden="true" />
        <span className="min-w-0 flex-1">{t("alerts.customer")}</span>
      </button>
      {open && (
        <SetupDialog
          text={t("alerts.customer")}
          onClose={() => {
            setOpen(false);
            setUpAlertsLater();
          }}
        />
      )}
    </>
  );
}
