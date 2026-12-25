"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { LockKeyhole, Store, Truck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useTranslation } from "@/lib/i18n";
import { useOmniNavigation } from "@/contexts/omnidrop-navigation-context";
import { usePiAuth } from "@/contexts/pi-auth-context";
import { ANDROID_APPS } from "@/lib/omnidrop/android-apps";
import { nativeRole } from "@/lib/omnidrop/native-app";
import { useOmnidrop } from "@/lib/omnidrop/store";
import { sessionAuthHeaders } from "@/lib/omnidrop/session-client";
import { OmniBackButton } from "./omni-back-button";
import type { OperatorAccess } from "./preview-access-screen";

const input = "rounded-lg border border-border bg-background px-3 py-2.5";
const label = "flex flex-col gap-1.5 text-sm font-medium";

/** The way to the other environment. A full page load: neither keeps the other's data in memory. */
export function OtherEntry({ title, text, href, action }: Record<"title" | "text" | "href" | "action", string>) {
  return (
    <div className="mt-5 border-t border-border pt-4 text-sm">
      <p className="font-semibold">{title}</p>
      <p className="mt-1 text-muted-foreground">{text}</p>
      <Button asChild variant="outline" className="mt-3 min-h-11 w-full"><a href={href}>{action}</a></Button>
    </div>
  );
}

export function TestnetAccess({ module, closed, onAccess }: {
  module: "merchant" | "rider";
  /** It was open and the platform took the access away. */
  closed: boolean;
  onAccess: (access: OperatorAccess) => void;
}) {
  const { user } = usePiAuth();
  const { t } = useTranslation();
  const merchant = module === "merchant";
  const Icon = merchant ? Store : Truck;
  const nav = useOmniNavigation();
  const register = nav.screens.includes("register");
  // The customer app only signs up here: the panel opens in its own app.
  // Closing the form (Back too) returns to the stores.
  const signupOnly = nativeRole() === "customer";
  const { setRole } = useOmnidrop();
  const opened = useRef(false);
  const openRegister = nav.open;
  useEffect(() => {
    if (!signupOnly) return;
    // After the navigation of this screen has started.
    const timer = window.setTimeout(() => openRegister("register"), 0);
    return () => window.clearTimeout(timer);
  }, [signupOnly, openRegister]);
  useEffect(() => {
    if (register) opened.current = true;
    else if (signupOnly && opened.current) setRole("customer");
  }, [register, signupOnly, setRole]);
  const [employee, setEmployee] = useState(false);
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState("");

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    const form = new FormData(e.currentTarget);
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/operator-access", {
        method: "POST", credentials: "same-origin", cache: "no-store",
        headers: { "content-type": "application/json", ...sessionAuthHeaders() },
        body: JSON.stringify({ ...Object.fromEntries(form), module, action: register ? "register" : "login",
          level: employee ? "employee" : "owner" }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        if (res.status === 409) return setError(t("pilotAccess.exists"));
        if (res.status === 429) return setError(t("pilotAccess.wait"));
        if (res.status === 401) return setError(t("pilotAccess.signInAgain"));
        if (res.status >= 500) throw new Error();
        return setError(t(register ? "pilotAccess.checkRequest" : "pilotAccess.checkAccess"));
      }
      if (register && data.status === "pending") {
        nav.setHold("register", null);
        return setSent(true);
      }
      if (!user || data.uid !== user.uid || data.module !== module || !data.actorId) throw new Error();
      onAccess({ verified: true, role: data.role, employee: data.level === "employee",
        lockedStoreId: merchant ? data.actorId : null, lockedRiderId: merchant ? null : data.actorId });
    } catch {
      setError(t("common.notConfirmed"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="mx-auto flex min-h-[65dvh] w-full max-w-md items-center px-4 py-8">
      <div className="w-full rounded-2xl border border-border bg-card p-5 shadow-sm">
        <div className="mb-5 flex items-center gap-3">
          {nav.canGoBack ? <OmniBackButton /> : (
            <span className="flex size-11 items-center justify-center rounded-full bg-secondary text-primary"><Icon className="size-5" /></span>
          )}
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-primary">{t("ui.authLoadingScreen.testnetPilot")}</p>
            <h1 className="text-xl font-bold">{t(`previewAccess.titles.${module}`)}</h1>
          </div>
        </div>
        <p className="mb-5 text-sm text-muted-foreground">{t("pilotAccess.about")}</p>
        {closed && (
          <p role="alert" className="mb-4 rounded-xl bg-destructive/10 p-3 text-sm text-destructive">{t("operators.closed")}</p>
        )}
        {signupOnly && (
          <div className="mb-4 rounded-xl bg-pi-gold-100 p-3 text-sm text-pi-violet-900">
            <p>{t("nativeApp.openIn", { app: ANDROID_APPS[module].name })}</p>
            <a href={ANDROID_APPS[module].url} className="mt-2 flex min-h-11 items-center justify-center rounded-lg border border-current px-3 text-center font-semibold">
              {t("rider.apk.download")} · {ANDROID_APPS[module].name}
            </a>
          </div>
        )}
        {!signupOnly && <div className="mb-4 grid grid-cols-2 gap-1 rounded-xl bg-pi-violet-100 p-1">
          {[false, true].map((tab) => (
            <button key={String(tab)} disabled={busy} aria-pressed={register === tab}
              className={`min-h-10 rounded-lg text-sm font-semibold ${register === tab ? "bg-pi-violet-700 text-white" : "text-pi-violet-700"}`}
              onClick={() => { if (tab) nav.open("register"); else nav.close("register"); setError(""); }}>
              {t(tab ? "ui.previewAccessScreen.signUp" : "ui.previewAccessScreen.logIn")}
            </button>
          ))}
        </div>}
        {signupOnly && !register ? null : register && sent ? (
          <p role="status">{t("pilotAccess.received")}</p>
        ) : (
          <form key={String(register)} onSubmit={submit} className="flex flex-col gap-4"
            onInput={() => { if (register) nav.setHold("register", "ask"); }}>
            {merchant && <div className="grid grid-cols-2 gap-2">
              {[false, true].map((staff) => (
                <Button type="button" key={String(staff)} disabled={busy} aria-pressed={employee === staff}
                  variant={staff === employee ? "default" : "outline"} onClick={() => { setEmployee(staff); setError(""); }}>
                  {t(staff ? "previewAccess.employeeAccount" : "previewAccess.ownerAccount")}
                </Button>
              ))}
            </div>}
            <label className={label}>{t("previewAccess.username")}
              <input className={input} name="username" required autoComplete="username" placeholder="@username" dir="ltr"
                readOnly={register} defaultValue={register ? "@" + (user?.username ?? "").replace(/^@/, "") : ""} />
            </label>
            {register && <>
              <label className={label}>{t("signup.fullName")}
                <input name="name" className={input} required minLength={2} maxLength={100} />
              </label>
              <label className={label}>{t(merchant ? "operators.storeAndAddress" : "operators.cityAndVehicle")}
                <input name="detail" className={input} required minLength={2} maxLength={160} />
              </label>
            </>}
            <label className={label}>{t("previewAccess.pin")}
              <input name="pin" className={input} required type="password" minLength={register ? 12 : 1}
                maxLength={128} autoComplete={register ? "new-password" : "current-password"} />
              {register && <span className="text-xs">{t("pilotAccess.newKey")}</span>}
            </label>
            {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
            <Button type="submit" disabled={busy || !user}><LockKeyhole className="size-4" />
              {busy ? "…" : t(register ? "signup.sendMerchant" : "previewAccess.enter")}
            </Button>
          </form>
        )}
        {!signupOnly && <OtherEntry title="Demo Local" text={t("ui.authLoadingScreen.freeAccess")}
          href="/?demo=1" action={t("ui.authLoadingScreen.openDemo")} />}
      </div>
    </section>
  );
}
