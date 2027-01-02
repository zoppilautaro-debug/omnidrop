"use client";

import { useEffect, useRef, useState } from "react";
import { BellRing, Pointer, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { useTranslation } from "@/lib/i18n";
import { ANDROID_APPS } from "@/lib/omnidrop/android-apps";
import {
  closeAlertGuide,
  confirmXiaomiSettings,
  openAlertGuide,
  openAlertSetting,
  SETTINGS,
  testPhoneAlarm,
  useAlertSetup,
  XIAOMI_SETTINGS,
  useNotListening,
  type AlertSetting,
} from "@/lib/omnidrop/native-alerts";
import { hearsByItself, nativeRole } from "@/lib/omnidrop/native-app";

/** What the phone will show: a question to allow, a switch to turn on or an option to choose. */
const SCREENS: Record<AlertSetting, "allow" | "switch" | "option"> = {
  notifications: "allow",
  background: "option",
  gps: "switch",
  battery: "allow",
  exactAlarm: "switch",
  fullScreen: "switch",
  autostart: "switch",
  noLimits: "option",
  lockScreen: "option",
};

/** The name of each setting, as the texts of the app have it. */
export const settingLabel = (item: AlertSetting) =>
  item === "notifications" ? "ui.riderHubSheets.notifications" : item === "gps" ? "ui.riderMap.enableGPS" : `alerts.${item}`;

const isHidden = (item: AlertSetting) => (XIAOMI_SETTINGS as readonly AlertSetting[]).includes(item);

/** That screen, drawn: all of it is grey but what to touch. */
function PhoneScreen({ item, app }: { item: AlertSetting; app: string }) {
  const { t } = useTranslation();
  const screen = SCREENS[item];
  const label = t(settingLabel(item));
  // A list of apps, each with its switch; the one of the GPS is the phone's.
  const listed = screen === "switch" && item !== "gps";
  const touch = screen === "allow" ? t("alerts.allow") : listed ? app : label;
  const bar = (width: string) => <span className={`h-2 rounded-full bg-muted-foreground/25 ${width}`} />;
  const control = (on: boolean) =>
    screen === "switch" ? (
      <span className={`flex h-5 w-9 shrink-0 rounded-full p-0.5 ${on ? "justify-end bg-pi-violet-700" : "bg-muted-foreground/25"}`}>
        <span className="size-4 rounded-full bg-white" />
      </span>
    ) : (
      <span className={`size-4 shrink-0 rounded-full border-2 ${on ? "border-4 border-pi-violet-700" : "border-muted-foreground/40"}`} />
    );
  const other = (width: string) => (
    <div className={`flex items-center gap-3 px-3 ${screen === "switch" ? "justify-between" : ""}`}>
      {screen === "switch" ? <>{bar(width)}{control(false)}</> : <>{control(false)}{bar(width)}</>}
    </div>
  );
  const finger = (
    <Pointer className="absolute -bottom-4 end-1 size-7 fill-background text-pi-violet-700 motion-safe:animate-bounce" />
  );
  return (
    <div
      role="img"
      aria-label={touch}
      className="mx-auto flex w-full max-w-72 flex-col gap-3 rounded-2xl border-4 border-foreground/70 bg-card px-3 py-4 text-sm"
    >
      {screen === "allow" ? (
        <>
          <div className="flex flex-col items-center gap-2">{bar("w-40")}{bar("w-28")}</div>
          <span className="relative rounded-full bg-pi-violet-700 py-2 text-center font-bold text-white">{touch}{finger}</span>
          <span className="flex justify-center rounded-full bg-muted py-3">{bar("w-16")}</span>
        </>
      ) : (
        <>
          {listed && <span className="px-3 text-xs text-muted-foreground">{label}</span>}
          {other("w-24")}
          <div
            className={`relative flex items-center gap-3 rounded-xl bg-pi-violet-100 px-3 py-2.5 font-semibold text-pi-violet-700 ${screen === "switch" ? "justify-between" : "pe-9"}`}
          >
            {screen === "switch" ? <>{touch}{control(true)}</> : <>{control(true)}{touch}</>}
            {finger}
          </div>
          {other("w-32")}
        </>
      )}
    </div>
  );
}

/**
 * v1.5.2: what the phone must allow for the alarm to be heard while it is locked, one step at a time, with a drawing of
 * the screen that opens. Back from it the guide goes on by itself: the phone says what changed, and what Xiaomi hides
 * counts as done once it was opened. The last page rings the real alarm.
 */
function SetupDialog({ text, onClose }: { text: string; onClose: () => void }) {
  const { t } = useTranslation();
  const { phone, missing, unconfirmed } = useAlertSetup();
  const app = ANDROID_APPS[nativeRole() ?? "customer"].name;
  const pending = missing as readonly AlertSetting[];
  // Kept, so that "step 2 of 5" does not move as they are done. Opened again with nothing missing, it goes over what
  // this phone does not let us check.
  const [first] = useState<readonly AlertSetting[]>(() => [
    ...missing,
    ...(phone?.maker === "xiaomi" && (unconfirmed || missing.length === 0) ? XIAOMI_SETTINGS : []),
  ]);
  const steps = [...SETTINGS, ...XIAOMI_SETTINGS].filter((item) => first.includes(item) || pending.includes(item));
  const [passed, setPassed] = useState<Partial<Record<AlertSetting, "opened" | "skipped">>>({});
  const [tried, setTried] = useState<AlertSetting | null>(null);
  const opened = useRef<AlertSetting | null>(null);
  const step = steps.find((item) => !passed[item] && (isHidden(item) || pending.includes(item)));
  const skipped = Object.values(passed).includes("skipped");

  useEffect(() => {
    const back = () => {
      const item = opened.current;
      if (document.visibilityState !== "visible" || !item) return;
      opened.current = null;
      if (isHidden(item)) setPassed((before) => ({ ...before, [item]: "opened" }));
      else setTried(item);
    };
    document.addEventListener("visibilitychange", back);
    return () => document.removeEventListener("visibilitychange", back);
  }, []);
  useEffect(() => {
    if (XIAOMI_SETTINGS.every((item) => passed[item] === "opened")) confirmXiaomiSettings();
  }, [passed]);
  // Something was left for later: there is nothing to celebrate.
  const ended = !step && skipped;
  useEffect(() => {
    if (ended) onClose();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ended]);

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        showCloseButton={false}
        // Android's Back closes the guide until the app is opened again; a stray tap outside does not.
        data-back-first=""
        onInteractOutside={(event) => event.preventDefault()}
        className="max-h-[92dvh] gap-3 overflow-y-auto p-4"
      >
        <div className="flex items-start gap-2 text-pi-violet-700">
          <BellRing className="mt-2.5 size-5 shrink-0" aria-hidden="true" />
          <DialogTitle className="min-w-0 flex-1 self-center leading-snug">
            {/* Up to v1.5.2, an OmniRider without the GPS linked only rings while it is open. */}
            {t(step || (phone?.linked === false && !hearsByItself()) ? "alerts.title" : "alerts.ready", { app })}
          </DialogTitle>
          <button
            type="button"
            onClick={onClose}
            aria-label={t("picker.close")}
            className="flex size-11 shrink-0 items-center justify-center rounded-full text-muted-foreground"
          >
            <X className="size-5" aria-hidden="true" />
          </button>
        </div>
        {step ? (
          <>
            {step === steps[0] && <p className="text-sm text-muted-foreground">{text}</p>}
            <div aria-live="polite">
              <p className="text-xs font-semibold text-muted-foreground">
                {t("alerts.step", { current: steps.indexOf(step) + 1, total: steps.length })}
              </p>
              <p className="font-bold">{t(settingLabel(step))}</p>
            </div>
            <PhoneScreen item={step} app={app} />
            <DialogDescription>{t(isHidden(step) ? "alerts.xiaomi" : "alerts.how")}</DialogDescription>
            {phone?.maker === "samsung" && step === "battery" && (
              <p className="text-sm text-muted-foreground">{t("alerts.samsung", { app })}</p>
            )}
            {tried === step && (
              <p role="status" className="text-sm font-semibold text-destructive">{t("alerts.stillOff")}</p>
            )}
            <Button
              type="button"
              onClick={() => {
                opened.current = step;
                openAlertSetting(step);
              }}
              className="min-h-12 bg-pi-violet-700 font-bold text-white hover:bg-pi-violet-600"
            >
              {t("alerts.turnOn")}
            </Button>
            <button
              type="button"
              onClick={() => setPassed((before) => ({ ...before, [step]: "skipped" }))}
              className="min-h-11 text-sm text-muted-foreground underline"
            >
              {t("ui.riderView.notNow")}
            </button>
          </>
        ) : (
          <>
            <DialogDescription>{t("alerts.tryIt")}</DialogDescription>
            <Button
              type="button"
              onClick={testPhoneAlarm}
              className="min-h-12 bg-pi-violet-700 font-bold text-white hover:bg-pi-violet-600"
            >
              {t("alerts.test")}
            </Button>
            <Button type="button" variant="outline" onClick={onClose} className="min-h-11">
              {t("picker.close")}
            </Button>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

/** OmniRider and OmniStore: as soon as the person is in its panel, never before, and again from its Help. */
export function AlertSetup() {
  const { t } = useTranslation();
  const { guide, incomplete, later, updating } = useAlertSetup();
  useEffect(() => {
    if (incomplete && !later && !updating) openAlertGuide();
  }, [incomplete, later, updating]);
  return guide && !updating ? <SetupDialog text={t("alerts.why")} onClose={closeAlertGuide} /> : null;
}

/** In the panel of the rider and of the store: what the phone should be doing by itself and is not. */
export function NotListeningNotice() {
  const { t } = useTranslation();
  if (!useNotListening()) return null;
  return (
    <button
      type="button"
      onClick={openAlertGuide}
      className="flex min-h-11 w-full items-center gap-3 rounded-xl border border-amber-700 bg-amber-50 px-3 py-2 text-start text-xs font-semibold text-amber-950"
    >
      <BellRing className="size-5 shrink-0" aria-hidden="true" />
      <span className="min-w-0 flex-1" role="alert">
        {t("alerts.notListening")} <span className="underline">{t("alerts.review")}</span>
      </span>
    </button>
  );
}

/** OmniDrop: one line where the customer follows an order; it never covers a purchase. `always`: also after "Not now". */
export function AlertSetupNotice({ always = false }: { always?: boolean }) {
  const { t } = useTranslation();
  const { incomplete, later } = useAlertSetup();
  const [open, setOpen] = useState(false);
  if (!open && (!incomplete || (later && !always))) return null;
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
            closeAlertGuide();
          }}
        />
      )}
    </>
  );
}
