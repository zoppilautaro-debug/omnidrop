"use client";

import { useCallback, useEffect, useState } from "react";
import { ChevronDown, VolumeX } from "lucide-react";
import { Button } from "@/components/ui/button";
import { settingLabel } from "@/components/omnidrop/alert-setup";
import { useTranslation } from "@/lib/i18n";
import { ANDROID_APPS } from "@/lib/omnidrop/android-apps";
import { openAlertGuide, SETTINGS, useAlertSetup, XIAOMI_SETTINGS, type PhoneAlerts } from "@/lib/omnidrop/native-alerts";
import { inPiBrowser, nativeRole, nativeVersion } from "@/lib/omnidrop/native-app";
import { PHONE_CHECKS, type PhoneReport } from "@/lib/omnidrop/phone-report";
import { callApi } from "@/lib/omnidrop/session-client";
import { useOmnidrop, type SupportTicket } from "@/lib/omnidrop/store";
import { isTestnetEnv } from "@/lib/system-config";

const CATEGORY = "merchant.helpIssues.appName";
const ISSUE = "report.issue";
const REFRESH_MS = 60_000;

/** The reports of /api/support as tickets: the ones of this account or, for the team, the latest of everybody. */
export function useSupportReports({ enabled, inbox = false }: { enabled: boolean; inbox?: boolean }) {
  const on = enabled && isTestnetEnv();
  const [reports, setReports] = useState<SupportTicket[]>([]);
  const load = useCallback(async () => {
    const data = await callApi(`/api/support${inbox ? "?inbox=1" : ""}`).then((answer) => answer.data, () => null);
    if (!data?.ok) return;
    setReports(data.tickets.map((ticket: SupportTicket) => ({ ...ticket, category: CATEGORY, issue: ISSUE, details: ticket.details || ISSUE })));
  }, [inbox]);
  useEffect(() => {
    if (!on) return;
    void load();
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void load();
    }, REFRESH_MS);
    return () => window.clearInterval(timer);
  }, [on, load]);
  const send = useCallback(async (body: Record<string, unknown>): Promise<{ ok: boolean; ticketId?: string }> => {
    const data = await callApi("/api/support", body).then((answer) => answer.data, () => null);
    if (data?.ok) await load();
    return { ok: data?.ok === true, ticketId: data?.id };
  }, [load]);
  return { reports, send };
}

/** This phone, as the app reads it (v1.5.2) or, in a browser and the versions before, as its user agent says. */
function phoneReport(alerts: PhoneAlerts | null, sound: boolean): PhoneReport {
  const device = /\(([^)]*)\)/.exec(navigator.userAgent)?.[1] ?? "";
  const role = nativeRole();
  const xiaomi = alerts?.maker === "xiaomi" ? XIAOMI_SETTINGS.map((item) => [item, alerts.confirmed ? null : false]) : [];
  return {
    app: role ? `${ANDROID_APPS[role].name} ${alerts?.app ?? nativeVersion()}` : inPiBrowser() ? "Pi Browser" : "Web",
    model: alerts?.model ?? device.replace(/^Linux; |Android [\d.]+(; )?|(; )?\bwv$|\s*Build\/[^;]*/g, "").slice(0, 80),
    android: alerts?.android ?? /Android ([\d.]+)/.exec(device)?.[1] ?? "",
    checks: {
      sound,
      ...Object.fromEntries([...(["listening", "linked", ...SETTINGS] as const).map((item) => [item, alerts?.[item]]), ...xiaomi]),
    },
    silence: alerts?.silence || undefined,
  };
}

/** What the phone said, in the words of its own settings. */
export function PhoneFacts({ phone }: { phone: PhoneReport }) {
  const { t, locale } = useTranslation();
  const label = (name: (typeof PHONE_CHECKS)[number]) =>
    name === "sound" ? "ui.merchantView.alertSound" : name === "linked" || name === "listening" ? `report.${name}` : settingLabel(name);
  // A phone that listens asks every few seconds: more than a minute without an answer is no connection, or it was put to sleep.
  const { silence = 0 } = phone;
  const time = (value: number, unit: "second" | "minute") => new Intl.NumberFormat(locale, { style: "unit", unit }).format(value);
  return (
    <div className="flex flex-col gap-1 rounded-lg bg-secondary/60 p-2 text-xs [overflow-wrap:anywhere]">
      <p className="font-semibold">
        <bdi>{[phone.app, phone.model, phone.android && `Android ${phone.android}`].filter(Boolean).join(" · ")}</bdi>
      </p>
      <ul className="flex flex-col gap-0.5">
        {PHONE_CHECKS.filter((name) => phone.checks[name] !== undefined).map((name) => (
          <li key={name} className={`flex gap-1.5 ${phone.checks[name] === false ? "font-semibold text-destructive" : ""}`}>
            <span className="w-3 shrink-0 text-center">{phone.checks[name] === null ? "?" : phone.checks[name] ? "✓" : "✗"}</span>
            <span className="min-w-0">{t(label(name))}</span>
          </li>
        ))}
        {silence > 0 && (
          <li className={`flex gap-1.5 ${silence > 60 ? "font-semibold text-destructive" : ""}`}>
            <span className="w-3 shrink-0 text-center">·</span>
            <span className="min-w-0">
              {t("report.silence", { time: silence > 60 ? time(Math.round(silence / 60), "minute") : time(silence, "second") })}
            </span>
          </li>
        )}
      </ul>
    </div>
  );
}

/**
 * Help of the rider and of the store, and the counter (v1.5.2): a problem with the sound or the app goes to /admin with
 * what the phone says of itself, which is shown before sending it. In the demo it stays in this browser, as the other
 * tickets.
 */
export function ReportProblem({ source, actorId, sound, demo, send }: {
  source: "merchant" | "rider";
  actorId: string;
  /** The switch of the alert sound of this panel. */
  sound: boolean;
  demo: boolean;
  send: ReturnType<typeof useSupportReports>["send"];
}) {
  const { t } = useTranslation();
  const { createSupportTicket } = useOmnidrop();
  const { phone: alerts } = useAlertSetup();
  const [open, setOpen] = useState(false);
  const [details, setDetails] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; ticketId?: string } | null>(null);
  // Mainnet has no inbox yet: nobody would read it there.
  if (!demo && !isTestnetEnv()) return null;

  async function submit() {
    const phone = phoneReport(alerts, sound);
    const note = details.trim();
    setBusy(true);
    setResult(null);
    const answer = demo
      ? createSupportTicket({
          source, category: CATEGORY, issue: ISSUE,
          details: [note, phone.app, phone.model, phone.android].filter(Boolean).join(" · "),
          ...(source === "rider" ? { riderId: actorId } : { storeId: actorId }),
        })
      : await send({ action: "report", source, details: note, phone, actorId });
    setBusy(false);
    setResult(answer);
    if (answer.ok) setDetails("");
  }

  return (
    <section className="rounded-2xl border border-pi-violet-700/40 bg-card">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="flex min-h-12 w-full items-center gap-3 px-4 py-3 text-start text-sm font-semibold"
      >
        <VolumeX className="size-5 shrink-0 text-pi-violet-700" aria-hidden="true" />
        <span className="min-w-0 flex-1">{t("report.button")}</span>
        <ChevronDown className={`size-4 shrink-0 text-muted-foreground transition-transform ${open ? "rotate-180" : ""}`} aria-hidden="true" />
      </button>
      {open && (
        <div className="flex flex-col gap-3 border-t border-border p-4">
          <label className="flex flex-col gap-1 text-xs font-semibold">
            {t("ui.riderHelpSheet.tellUsMoreOptional")}
            <textarea
              value={details}
              maxLength={300}
              rows={2}
              onChange={(event) => setDetails(event.target.value)}
              className="rounded-xl border border-input bg-background px-3 py-2 text-sm font-normal"
            />
          </label>
          <p className="text-xs text-muted-foreground">{t("report.sends")}</p>
          <PhoneFacts phone={phoneReport(alerts, sound)} />
          <Button type="button" disabled={busy} onClick={() => void submit()} className="min-h-11">
            {t("ui.controlTowerView.send")}
          </Button>
          {result && (
            <p role={result.ok ? "status" : "alert"} className={`text-sm ${result.ok ? "text-pi-violet-700" : "text-destructive"}`}>
              {!result.ok
                ? t("ui.riderHelpSheet.couldNotSendTheTicketTryAgain")
                : source === "rider"
                  ? t("ui.riderHelpSheet.ticketValue1SentToSupportFollowIt", { value1: result.ticketId ?? "" })
                  : t("ui.merchantView.requestSentToSupportFollowItIn")}
            </p>
          )}
          {alerts && (
            <Button type="button" variant="outline" onClick={openAlertGuide} className="h-auto min-h-11 whitespace-normal">
              {t("alerts.review")}
            </Button>
          )}
        </div>
      )}
    </section>
  );
}
