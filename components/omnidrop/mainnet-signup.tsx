"use client";

import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { useOmniNavigation } from "@/contexts/omnidrop-navigation-context";
import { useTranslation } from "@/lib/i18n";
import { sessionAuthHeaders } from "@/lib/omnidrop/session-client";
import { PILOT_URL } from "@/lib/system-config";
import { LinkWithCopy } from "./mainnet-notice";

type Module = "merchant" | "rider";
type Status = "pending" | "approved" | "rejected";
interface Application { module: Module; status: Status; submittedAt: string | null }
interface ReviewedApplication extends Application { uid: string; username: string; name: string; detail: string; contact: string }

const input = "w-full min-w-0 rounded-lg border border-border bg-background px-3 py-2.5";
const label = "flex flex-col gap-1.5 text-sm font-medium";

async function call(query = "", body?: Record<string, unknown>) {
  const response = await fetch(`/api/applications${query}`, {
    method: body ? "POST" : "GET",
    headers: { ...(body && { "content-type": "application/json" }), ...sessionAuthHeaders() },
    credentials: "same-origin",
    cache: "no-store",
    signal: AbortSignal.timeout(15_000),
    body: body && JSON.stringify(body),
  });
  return { status: response.status, data: await response.json() };
}

function StatusBadge({ status }: { status: Status }) {
  const { t } = useTranslation();
  return (
    <span className="inline-flex shrink-0 rounded-full bg-pi-gold-100 px-2 py-0.5 text-xs font-semibold text-pi-gold-700">
      {t(`admin.promoStatus.${status}`)}
    </span>
  );
}

/**
 * Early sign-up of a store or rider in Mainnet (/api/applications). While its
 * switch is off, or the server does not answer, it shows `closed` instead.
 */
export function MainnetSignup({ module, closed }: { module: Module; closed: ReactNode }) {
  const { t } = useTranslation();
  const { setHold } = useOmniNavigation();
  const [state, setState] = useState<{ application: Application | null } | "closed" | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let stopped = false;
    call()
      .then(({ data }) => {
        if (stopped) return;
        if (data.open !== true) return setState("closed");
        setState({ application: data.applications.find((item: Application) => item.module === module) ?? null });
      })
      .catch(() => { if (!stopped) setState("closed"); });
    return () => { stopped = true; };
  }, [module]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setError(null);
    try {
      const { status, data } = await call("", {
        action: "submit", module, name: form.get("name"), detail: form.get("detail"),
        contact: form.get("contact"), consent: form.get("consent") === "on",
      });
      if (data.ok) {
        setHold("register", null);
        setState({ application: data.application });
      } else {
        const problem = { 401: "signInAgain", 409: "exists", 422: "checkRequest", 429: "wait" }[status];
        setError(problem ? `pilotAccess.${problem}` : "common.notConfirmed");
      }
    } catch {
      setError("common.notConfirmed");
    } finally {
      setBusy(false);
    }
  }

  if (!state) return <p role="status" className="text-sm text-muted-foreground">{t("common.wait")}</p>;
  if (state === "closed") return <>{closed}</>;
  const { application } = state;
  return (
    <section aria-labelledby="mainnet-signup" className="flex flex-col gap-3 text-sm">
      <div className="flex items-center justify-between gap-2">
        <h2 id="mainnet-signup" className="text-lg font-bold">{t("ui.previewAccessScreen.signUp")}</h2>
        {application && <StatusBadge status={application.status} />}
      </div>
      {application ? (
        application.status !== "rejected" && (
          <p role="status">{t(application.status === "approved" ? "mainnet.preapproved" : "mainnet.early")}</p>
        )
      ) : (
        <form onSubmit={submit} onInput={() => setHold("register", "ask")} className="flex flex-col gap-4">
          <p className="rounded-lg bg-pi-gold-100 p-3 text-pi-violet-900">{t("mainnet.early")}</p>
          <label className={label}>{t("signup.fullName")}
            <input name="name" className={input} required minLength={2} maxLength={100} autoComplete="name" />
          </label>
          <label className={label}>{t(module === "merchant" ? "operators.storeAndAddress" : "operators.cityAndVehicle")}
            <input name="detail" className={input} required minLength={2} maxLength={160} />
          </label>
          <label className={label}>{t("signup.contact")}
            <input name="contact" className={input} required type="tel" dir="ltr" minLength={6} maxLength={40} autoComplete="tel" placeholder="+54 223 …" />
          </label>
          <label className="flex items-start gap-2 text-xs">
            <input name="consent" type="checkbox" required className="mt-0.5 size-5 shrink-0 accent-pi-violet-700" />
            <span>
              {t("mainnet.consent")}{" "}
              <a href="/privacy" target="_blank" rel="noopener noreferrer" className="font-semibold underline">{t("legal.privacy.text2")}</a>
            </span>
          </label>
          {error && <p role="alert" className="font-semibold text-destructive">{t(error)}</p>}
          <Button type="submit" disabled={busy} className="min-h-11 w-full">{busy ? "…" : t("signup.sendMerchant")}</Button>
        </form>
      )}
    </section>
  );
}

/** /admin in Mainnet, only for the Propietario: the applications. The server checks the role again. */
export function MainnetApplications() {
  const { t, locale } = useTranslation();
  const [list, setList] = useState<ReviewedApplication[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);

  const reload = useCallback(async () => {
    try {
      const { data } = await call("?review=1");
      if (!data.ok) throw new Error();
      setList(data.applications);
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, []);
  useEffect(() => void reload(), [reload]);

  async function review(item: ReviewedApplication, decision: "approve" | "reject") {
    setBusy(true);
    const saved = await call("", { action: "review", module: item.module, uid: item.uid, decision })
      .then(({ data }) => data.ok === true)
      .catch(() => false);
    await reload();
    if (!saved) setFailed(true);
    setBusy(false);
  }

  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col gap-4 bg-background px-4 py-6">
      <Link href="/" className="w-fit text-sm font-medium text-primary underline-offset-4 hover:underline">{t("legal.privacy.text1")}</Link>
      <h1 className="text-xl font-bold">{t("operators.title")}</h1>
      <p className="rounded-xl bg-pi-gold-100 p-3 text-sm text-pi-violet-900">{t("mainnet.review")}</p>
      {/* The pilot keeps its own applications. "_top": out of PiNet's frame, as in PilotLink. */}
      <div>
        <LinkWithCopy url={`${PILOT_URL}/admin`} label={`${t("admin.dashboardTitle")} · ${t("ui.appHeader.testnetPilot")}`} target="_top" />
      </div>
      <Button type="button" variant="outline" disabled={busy} className="min-h-11 self-start" onClick={() => void reload()}>
        {t("operators.refresh")}
      </Button>
      {failed && <p role="alert" className="rounded-xl bg-destructive/10 p-3 text-sm text-destructive">{t("common.notConfirmed")}</p>}
      {list === null ? (
        !failed && <p role="status" className="text-sm text-muted-foreground">{t("common.wait")}</p>
      ) : list.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t("operators.nonePending")}</p>
      ) : (
        <ul className="flex flex-col gap-3">
          {list.map((item) => (
            <li key={`${item.module}:${item.uid}`} className="flex flex-col gap-2 rounded-xl border border-border bg-card p-3 text-sm">
              <div className="flex items-start justify-between gap-2">
                <p className="min-w-0 break-words font-semibold"><bdi>{item.name}</bdi> · {t(`nav.${item.module}`)}</p>
                <StatusBadge status={item.status} />
              </div>
              <p className="break-all text-xs text-muted-foreground"><bdi>@{item.username}</bdi></p>
              <p className="break-words"><bdi>{item.detail}</bdi></p>
              <p><a href={`tel:${item.contact.replace(/[^\d+]/g, "")}`} dir="ltr" className="font-semibold underline">{item.contact}</a></p>
              {item.submittedAt && <p className="text-xs text-muted-foreground">{new Date(item.submittedAt).toLocaleString(locale)}</p>}
              <div className="flex flex-wrap gap-2">
                {item.status !== "approved" && (
                  <Button type="button" disabled={busy} className="min-h-11 flex-auto" onClick={() => void review(item, "approve")}>{t("admin.approvePromo")}</Button>
                )}
                {item.status !== "rejected" && (
                  <Button type="button" variant="outline" disabled={busy} className="min-h-11 flex-auto" onClick={() => void review(item, "reject")}>{t("admin.rejectPromo")}</Button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
