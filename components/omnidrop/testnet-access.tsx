"use client";

import { useState, type FormEvent } from "react";
import { LockKeyhole, Store, Truck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useTranslation } from "@/lib/i18n";
import { usePiAuth } from "@/contexts/pi-auth-context";
import { sessionAuthHeaders } from "@/lib/omnidrop/session-client";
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
  const { t, language } = useTranslation();
  const es = language === "es";
  const merchant = module === "merchant";
  const Icon = merchant ? Store : Truck;
  const [register, setRegister] = useState(false);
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
        if (res.status === 409) return setError(es ? "Ya existe una solicitud para esta cuenta." : "An application already exists for this account.");
        if (res.status === 429) return setError(es ? "Esperá un minuto y volvé a intentar." : "Wait a minute and try again.");
        if (res.status === 401) return setError(es ? "Iniciá sesión en Pi nuevamente." : "Please sign in to Pi again.");
        if (res.status >= 500) throw new Error();
        return setError(register
          ? (es ? "Revisá los datos de la solicitud." : "Check your application details.")
          : (es ? "Verificá tus datos y que el acceso esté aprobado." : "Check your credentials and access approval."));
      }
      if (register && data.status === "pending") return setSent(true);
      if (!user || data.uid !== user.uid || data.module !== module || !data.actorId) throw new Error();
      onAccess({ verified: true, role: data.role, employee: data.level === "employee",
        lockedStoreId: merchant ? data.actorId : null, lockedRiderId: merchant ? null : data.actorId });
    } catch {
      setError(es ? "No pudimos confirmar la operación. Reintentá." : "Unable to confirm. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="mx-auto flex min-h-[65dvh] w-full max-w-md items-center px-4 py-8">
      <div className="w-full rounded-2xl border border-border bg-card p-5 shadow-sm">
        <div className="mb-5 flex items-center gap-3">
          <span className="flex size-11 items-center justify-center rounded-full bg-secondary text-primary"><Icon className="size-5" /></span>
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-primary">{t("ui.authLoadingScreen.testnetPilot")}</p>
            <h1 className="text-xl font-bold">{t(`previewAccess.titles.${module}`)}</h1>
          </div>
        </div>
        <p className="mb-5 text-sm text-muted-foreground">{es
          ? "Ingresá con tu acceso aprobado o solicitá el alta con tu sesión Pi. Nunca uses la frase de tu billetera."
          : "Use your approved access or apply with your Pi session. Never enter your wallet passphrase."}</p>
        {closed && (
          <p role="alert" className="mb-4 rounded-xl bg-destructive/10 p-3 text-sm text-destructive">{t("operators.closed")}</p>
        )}
        <div className="mb-4 grid grid-cols-2 gap-1 rounded-xl bg-pi-violet-100 p-1">
          {[false, true].map((tab) => (
            <button key={String(tab)} disabled={busy} aria-pressed={register === tab}
              className={`min-h-10 rounded-lg text-sm font-semibold ${register === tab ? "bg-pi-violet-700 text-white" : "text-pi-violet-700"}`}
              onClick={() => { setRegister(tab); setError(""); }}>
              {t(tab ? "ui.previewAccessScreen.signUp" : "ui.previewAccessScreen.logIn")}
            </button>
          ))}
        </div>
        {register && sent ? (
          <p role="status">{es ? "Solicitud recibida. El equipo debe aprobarla y vincular tu cuenta." : "Application received. The team must approve it and link your account."}</p>
        ) : (
          <form key={String(register)} onSubmit={submit} className="flex flex-col gap-4">
            {merchant && <div className="grid grid-cols-2 gap-2">
              {[false, true].map((staff) => (
                <Button type="button" key={String(staff)} disabled={busy} aria-pressed={employee === staff}
                  variant={staff === employee ? "default" : "outline"} onClick={() => { setEmployee(staff); setError(""); }}>
                  {t(staff ? "previewAccess.employeeAccount" : "previewAccess.ownerAccount")}
                </Button>
              ))}
            </div>}
            <label className={label}>{t("previewAccess.username")}
              <input className={input} name="username" required autoComplete="username" placeholder="@username"
                readOnly={register} defaultValue={register ? "@" + (user?.username ?? "").replace(/^@/, "") : ""} />
            </label>
            {register && <>
              <label className={label}>{es ? "Nombre y apellido" : "Full name"}
                <input name="name" className={input} required minLength={2} maxLength={100} />
              </label>
              <label className={label}>{merchant ? (es ? "Comercio y dirección" : "Store and address") : (es ? "Ciudad y vehículo" : "City and vehicle")}
                <input name="detail" className={input} required minLength={2} maxLength={160} />
              </label>
            </>}
            <label className={label}>{t("previewAccess.pin")}
              <input name="pin" className={input} required type="password" minLength={register ? 12 : 1}
                maxLength={128} autoComplete={register ? "new-password" : "current-password"} />
              {register && <span className="text-xs">{es ? "Creá una clave exclusiva de al menos 12 caracteres." : "Create a unique key with at least 12 characters."}</span>}
            </label>
            {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
            <Button type="submit" disabled={busy || !user}><LockKeyhole className="size-4" />
              {busy ? "…" : register ? (es ? "Enviar solicitud" : "Submit application") : t("previewAccess.enter")}
            </Button>
          </form>
        )}
        <OtherEntry title="Demo Local" text={t("ui.authLoadingScreen.freeAccess")}
          href="/?demo=1" action={t("ui.authLoadingScreen.openDemo")} />
      </div>
    </section>
  );
}
