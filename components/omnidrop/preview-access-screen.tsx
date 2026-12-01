"use client";

import { useState, type FormEvent, type ReactNode } from "react";
import { LockKeyhole, ShieldCheck, Store, Truck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { usePiAuth } from "@/contexts/pi-auth-context";
import { useSubAccounts } from "@/contexts/subaccount-context";
import type { PreviewModule } from "@/contexts/subaccount-context";
import { useTranslation } from "@/lib/i18n";
import { RoleOnboardingForm } from "@/components/omnidrop/role-onboarding-form";

/** Demo-only access PIN: shown and accepted only in Pi preview mode (browser demo). */
const DEMO_PIN = "1234";

function normalizedUsername(value: string): string {
  return value.trim().replace(/^@/, "").toLowerCase();
}

function moduleIcon(module: PreviewModule) {
  if (module === "merchant") return Store;
  if (module === "rider") return Truck;
  return ShieldCheck;
}

export function PreviewAccessScreen({ module }: { module: PreviewModule }) {
  const {
    merchantEmployeeUsername,
    adminSupportUsername,
    setAdminPreviewMode,
    setMerchantPreviewMode,
    setPreviewAccess,
  } = useSubAccounts();
  const { t, language } = useTranslation();
  // Demo mode = Pi preview mode. Outside it there is no demo PIN and no bypass:
  // operational access needs a role assigned and verified by the platform.
  const { previewMode } = usePiAuth();
  // Merchant and Rider: "Ingresar" (demo quick access) or
  // "Registrarme" (sign-up request reviewed in /admin).
  const [accessTab, setAccessTab] = useState<"login" | "register">("login");
  const [requestSent, setRequestSent] = useState(false);
  const canRegister = module === "merchant" || module === "rider";

  /**
   * After a sign-up. Demo: enter the panel in evaluation mode. Real Pi
   * session: the request is recorded, but it grants no access by itself.
   */
  function enterEvaluation(registeredUsername: string) {
    if (!previewMode) {
      setRequestSent(true);
      return;
    }
    setPreviewAccess({ module, username: registeredUsername, accessLevel: "owner" });
    if (module === "merchant") setMerchantPreviewMode("owner");
  }
  const ownerUsername =
    module === "admin" ? "@admin" : module === "merchant" ? "@dueno" : "@rider";
  const employeeUsername =
    module === "admin"
      ? adminSupportUsername ?? "@soporte"
      : module === "merchant"
        ? merchantEmployeeUsername ?? "@mostrador"
        : null;
  const [username, setUsername] = useState(ownerUsername);
  const [pin, setPin] = useState(DEMO_PIN);
  const [error, setError] = useState(false);
  const Icon = moduleIcon(module);

  function chooseAccount(kind: "owner" | "employee") {
    setUsername(kind === "owner" ? ownerUsername : employeeUsername ?? ownerUsername);
    setPin(DEMO_PIN);
    setError(false);
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    // Never accept the demo PIN outside demo mode.
    if (!previewMode) {
      setError(true);
      return;
    }
    const enteredUsername = normalizedUsername(username);
    const owner = normalizedUsername(ownerUsername);
    const employee = employeeUsername
      ? normalizedUsername(employeeUsername)
      : null;
    const isOwner = enteredUsername === owner;
    const isEmployee = employee !== null && enteredUsername === employee;

    if (
      pin !== DEMO_PIN ||
      (!isOwner && !isEmployee) ||
      !/^[a-z0-9_]{3,30}$/.test(enteredUsername)
    ) {
      setError(true);
      return;
    }

    const accessLevel =
      module === "admin" && isEmployee
        ? "support"
        : isEmployee
          ? "employee"
          : "owner";

    setPreviewAccess({
      module,
      username: `@${enteredUsername}`,
      accessLevel,
    });
    if (module === "admin") {
      setAdminPreviewMode(isEmployee ? "support" : "owner");
    }
    if (module === "merchant") {
      setMerchantPreviewMode(isEmployee ? "counter" : "owner");
    }
  }

  return (
    <section
      aria-labelledby="preview-access-title"
      className="mx-auto flex min-h-[65dvh] w-full max-w-md items-center px-4 py-8"
    >
      <div className="w-full rounded-2xl border border-border bg-card p-5 shadow-sm">
        <div className="mb-5 flex items-center gap-3">
          <span className="flex size-11 shrink-0 items-center justify-center rounded-full bg-secondary text-primary">
            <Icon className="size-5" aria-hidden="true" />
          </span>
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-primary">
              {t("previewAccess.eyebrow")}
            </p>
            <h1 id="preview-access-title" className="text-xl font-bold">
              {t(`previewAccess.titles.${module}`)}
            </h1>
          </div>
        </div>

        <p className="mb-5 text-sm text-muted-foreground">
          {t("previewAccess.description")}
        </p>

        {canRegister && (
          <div
            role="tablist"
            aria-label={language === "es" ? "Ingresar o registrarme" : "Log in or sign up"}
            className="mb-4 grid grid-cols-2 gap-1 rounded-xl bg-pi-violet-100 p-1"
          >
            {(["login", "register"] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                role="tab"
                aria-selected={accessTab === tab}
                onClick={() => setAccessTab(tab)}
                className={`min-h-10 rounded-lg text-sm font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pi-violet-700 ${
                  accessTab === tab ? "bg-pi-violet-700 text-white shadow-sm" : "text-pi-violet-700 hover:bg-white/60"
                }`}
              >
                {tab === "login"
                  ? language === "es" ? "Ingresar" : "Log in"
                  : language === "es" ? "Registrarme" : "Sign up"}
              </button>
            ))}
          </div>
        )}

        {module !== "admin" && accessTab === "register" ? (
          requestSent ? (
            <p role="status" className="rounded-xl bg-pi-violet-100 p-3 text-sm text-pi-violet-900">
              {language === "es"
                ? "Tu solicitud quedó registrada. El acceso operativo se habilita cuando la plataforma verifique tu rol."
                : "Your request was recorded. Operational access opens once the platform verifies your role."}
            </p>
          ) : (
            <RoleOnboardingForm module={module} onEnterEvaluation={enterEvaluation} />
          )
        ) : !previewMode ? (
          <div role="status" className="flex flex-col gap-2 rounded-xl border border-pi-gold-400/60 bg-pi-gold-100 p-3 text-sm text-pi-violet-900">
            <p className="font-semibold">
              {language === "es" ? "Acceso con rol verificado" : "Verified role required"}
            </p>
            <p>
              {language === "es"
                ? `El acceso operativo de ${module === "merchant" ? "Comercio" : module === "rider" ? "Rider" : "Admin"} requiere un rol asignado y verificado por la plataforma. Todavía no está habilitado para cuentas Pi reales.`
                : `Operational access to ${module === "merchant" ? "Merchant" : module === "rider" ? "Rider" : "Admin"} requires a role assigned and verified by the platform. It is not enabled yet for real Pi accounts.`}
            </p>
            {canRegister && (
              <p className="text-xs">
                {language === "es"
                  ? "Podés enviar tu solicitud de alta desde \"Registrarme\"."
                  : "You can send your sign-up request from \"Sign up\"."}
              </p>
            )}
          </div>
        ) : (
        <>
        {employeeUsername && (
          <div
            role="group"
            aria-label={t("previewAccess.accountType")}
            className="mb-4 grid grid-cols-2 gap-2"
          >
            <Button
              type="button"
              size="sm"
              variant={
                normalizedUsername(username) === normalizedUsername(ownerUsername)
                  ? "default"
                  : "outline"
              }
              onClick={() => chooseAccount("owner")}
            >
              {t("previewAccess.ownerAccount")}
            </Button>
            <Button
              type="button"
              size="sm"
              variant={
                normalizedUsername(username) === normalizedUsername(employeeUsername)
                  ? "default"
                  : "outline"
              }
              onClick={() => chooseAccount("employee")}
            >
              {t("previewAccess.employeeAccount")}
            </Button>
          </div>
        )}

        <form onSubmit={submit} className="flex flex-col gap-4">
          <label className="flex flex-col gap-1.5 text-sm font-medium">
            {t("previewAccess.username")}
            <input
              autoComplete="username"
              maxLength={31}
              value={username}
              onChange={(event) => {
                setUsername(event.target.value);
                setError(false);
              }}
              className="rounded-lg border border-border bg-background px-3 py-2.5"
              placeholder="@usuario"
              required
            />
          </label>
          <label className="flex flex-col gap-1.5 text-sm font-medium">
            {t("previewAccess.pin")}
            <input
              autoComplete="current-password"
              type="password"
              inputMode="numeric"
              value={pin}
              onChange={(event) => {
                setPin(event.target.value);
                setError(false);
              }}
              className="rounded-lg border border-border bg-background px-3 py-2.5"
              required
            />
          </label>
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {t("previewAccess.invalid")}
            </p>
          )}
          <Button type="submit" className="w-full">
            <LockKeyhole className="size-4" aria-hidden="true" />
            {t("previewAccess.enter")}
          </Button>
          <p className="text-center text-xs text-muted-foreground">
            {t("previewAccess.demoPin").replace("{pin}", DEMO_PIN)}
          </p>
        </form>
        </>
        )}
      </div>
    </section>
  );
}

export function PreviewAccessGate({
  module,
  children,
}: {
  module: PreviewModule;
  children: ReactNode;
}) {
  const { previewMode } = usePiAuth();
  const { previewAccess } = useSubAccounts();

  // Real Pi session (no demo mode): no operational panel until roles are
  // verified by the platform; a demo access saved in this browser does not count.
  if (!previewMode) {
    return <PreviewAccessScreen key={module} module={module} />;
  }
  // Demo mode: the demo access (PIN 1234 or a demo sign-up) opens the module.
  if (previewAccess?.module !== module) {
    return <PreviewAccessScreen key={module} module={module} />;
  }
  return <>{children}</>;
}
