"use client";

import { createContext, useContext, useEffect, useState, type FormEvent, type ReactNode } from "react";
import { LockKeyhole, ShieldCheck, Store, Truck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { usePiAuth } from "@/contexts/pi-auth-context";
import { useSubAccounts } from "@/contexts/subaccount-context";
import type { PreviewModule } from "@/contexts/subaccount-context";
import { useTranslation } from "@/lib/i18n";
import { RoleOnboardingForm } from "@/components/omnidrop/role-onboarding-form";
import { isTestnetEnv } from "@/lib/system-config";
import { forgetOperator, recallOperator, rememberOperator, stillApproved } from "@/lib/omnidrop/operator-session";
import { readServerRole } from "@/lib/omnidrop/server-role";
import { EvaluatorGuide } from "./evaluator-guide";
import { OtherEntry, TestnetAccess } from "./testnet-access";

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

/**
 * notice (Bloque 6C, Pi Testnet): why a real Pi session cannot open the
 * module: no operational role yet, or a role not linked to a store/rider.
 */
export function PreviewAccessScreen({
  module,
  notice,
}: {
  module: PreviewModule;
  notice?: "role_required" | "not_linked";
}) {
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
              {previewMode ? "Demo Local" : t("previewAccess.eyebrow")}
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
            aria-label={t("ui.previewAccessScreen.logInOrSignUp")}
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
                  ? t("ui.previewAccessScreen.logIn")
                  : t("ui.previewAccessScreen.signUp")}
              </button>
            ))}
          </div>
        )}

        {module !== "admin" && accessTab === "register" ? (
          requestSent ? (
            <p role="status" className="rounded-xl bg-pi-violet-100 p-3 text-sm text-pi-violet-900">
              {t("ui.previewAccessScreen.yourRequestWasRecordedOperationalAccessOpens")}
            </p>
          ) : (
            <RoleOnboardingForm module={module} onEnterEvaluation={enterEvaluation} />
          )
        ) : !previewMode ? (
          <div role="status" className="flex flex-col gap-2 rounded-xl border border-pi-gold-400/60 bg-pi-gold-100 p-3 text-sm text-pi-violet-900">
            <p className="font-semibold">
              {t("ui.previewAccessScreen.verifiedRoleRequired")}
            </p>
            <p>
              {notice === "not_linked"
                ? language === "es"
                  ? `Tu cuenta tiene el rol de ${module === "merchant" ? "Comercio" : "Rider"}, pero no está vinculada a ${module === "merchant" ? "un local" : "un rider"} de la app. Pedile a la plataforma que la vincule.`
                  : `Your account has the ${module === "merchant" ? "Merchant" : "Rider"} role but is not linked to ${module === "merchant" ? "a store" : "a rider"} in the app. Ask the platform to link it.`
                : notice === "role_required"
                  ? language === "es"
                    ? `El acceso operativo de ${module === "merchant" ? "Comercio" : "Rider"} requiere un rol asignado y verificado por la plataforma en el servidor. Tu cuenta Pi todavía no lo tiene.`
                    : `Operational access to ${module === "merchant" ? "Merchant" : "Rider"} requires a role assigned and verified by the platform on the server. Your Pi account does not have it yet.`
                  : language === "es"
                    ? `El acceso operativo de ${module === "merchant" ? "Comercio" : module === "rider" ? "Rider" : "Admin"} requiere un rol asignado y verificado por la plataforma. Todavía no está habilitado para cuentas Pi reales.`
                    : `Operational access to ${module === "merchant" ? "Merchant" : module === "rider" ? "Rider" : "Admin"} requires a role assigned and verified by the platform. It is not enabled yet for real Pi accounts.`}
            </p>
            {canRegister && (
              <p className="text-xs">
                {t("ui.previewAccessScreen.youCanSendYourSignUpRequest")}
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
          <EvaluatorGuide role={module} />
        </form>
        </>
        )}
        {previewMode && canRegister && isTestnetEnv() && (
          <OtherEntry title={t("ui.authLoadingScreen.testnetPilot")} text={t("ui.authLoadingScreen.withApproval")}
            href="/" action={t("ui.previewAccessScreen.logIn")} />
        )}
      </div>
    </section>
  );
}

/**
 * Bloque 6C: operational access verified on the server (Pi Testnet). A
 * merchant works only with its linked store and a rider only as its linked
 * rider (omnidrop_users.actor_id); an admin may pick any store or rider. In
 * the demo nothing is locked.
 */
export interface OperatorAccess {
  employee?: boolean;
  verified: boolean;
  role: string | null;
  lockedStoreId: string | null;
  lockedRiderId: string | null;
}

const DEMO_OPERATOR: OperatorAccess = { verified: false, role: null, lockedStoreId: null, lockedRiderId: null };
const OperatorAccessContext = createContext<OperatorAccess>(DEMO_OPERATOR);

export function useOperatorAccess(): OperatorAccess {
  return useContext(OperatorAccessContext);
}

/** NAV-1: this tab's approved access (no PIN, no token), so it is not asked again. */
function tabStorage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.sessionStorage;
  } catch {
    return null;
  }
}

/** How often an open Merchant or Rider screen asks the server whether it still has its access. */
const ACCESS_CHECK_MS = 30_000;

function TestnetGate({ module, children }: { module: "merchant" | "rider"; children: ReactNode }) {
  const { user } = usePiAuth();
  const [access, setAccess] = useState<OperatorAccess | null>(() =>
    recallOperator(tabStorage(), user?.uid, module),
  );
  const [closed, setClosed] = useState(false);
  // Revoked in /admin: the open screen closes too. While the server does not
  // answer nothing changes here: it already refuses that account every order.
  useEffect(() => {
    if (!access) return;
    let stopped = false;
    const check = async () => {
      const server = document.visibilityState === "visible" ? await readServerRole() : null;
      if (stopped || !server || stillApproved(access, server)) return;
      forgetOperator(tabStorage(), module);
      setClosed(true);
      setAccess(null);
    };
    void check();
    const timer = window.setInterval(check, ACCESS_CHECK_MS);
    document.addEventListener("visibilitychange", check);
    return () => {
      stopped = true;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", check);
    };
  }, [access, module]);
  if (!access) {
    return (
      <TestnetAccess
        module={module}
        closed={closed}
        onAccess={(granted) => {
          rememberOperator(tabStorage(), user?.uid, module, {
            verified: true,
            role: granted.role,
            employee: granted.employee === true,
            lockedStoreId: granted.lockedStoreId,
            lockedRiderId: granted.lockedRiderId,
          });
          setAccess(granted);
        }}
      />
    );
  }
  return <OperatorAccessContext.Provider value={access}>{children}</OperatorAccessContext.Provider>;
}

export function PreviewAccessGate({
  module,
  children,
}: {
  module: PreviewModule;
  children: ReactNode;
}) {
  const { previewMode, user } = usePiAuth();
  const { previewAccess } = useSubAccounts();
  if (!previewMode && isTestnetEnv() && module !== "admin") {
    return <TestnetGate key={`${user?.uid}:${module}`} module={module}>{children}</TestnetGate>;
  }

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
