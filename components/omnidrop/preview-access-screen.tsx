"use client";

import { createContext, useContext, useEffect, useState, type FormEvent, type ReactNode } from "react";
import { LockKeyhole, ShieldCheck, Store, Truck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { usePiAuth } from "@/contexts/pi-auth-context";
import { OmniNavigationProvider, useOmniNavigation } from "@/contexts/omnidrop-navigation-context";
import { useSubAccounts } from "@/contexts/subaccount-context";
import type { PreviewModule } from "@/contexts/subaccount-context";
import { useTranslation } from "@/lib/i18n";
import { RoleOnboardingForm } from "@/components/omnidrop/role-onboarding-form";
import { isMainnetBlocked, isTestnetEnv } from "@/lib/system-config";
import { isNativeApp, workStorage } from "@/lib/omnidrop/native-app";
import { APP_ACCESS_MAX_AGE_MS, forgetOperator, recallOperator, rememberOperator, stillApproved } from "@/lib/omnidrop/operator-session";
import { readServerRole } from "@/lib/omnidrop/server-role";
import { EvaluatorGuide } from "./evaluator-guide";
import { NavigationPrompts } from "./navigation-prompts";
import { OmniBackButton } from "./omni-back-button";
import { AccessApp, AccessChoices, useAccessScreen } from "./access-choices";
import { AlertSetup } from "./alert-setup";
import { AppUpdate } from "./app-install";
import { MainnetSignup } from "./mainnet-signup";
import { PilotLink } from "./mainnet-notice";
import { MyStoreCard } from "./own-store";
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

export function PreviewAccessScreen({ module, closed = false, onStore }: {
  module: PreviewModule;
  /** Mainnet: its store was open and the team closed it. */
  closed?: boolean;
  /** Mainnet: opens the panel of the store this account signed up. */
  onStore?: (storeId: string) => void;
}) {
  const {
    merchantEmployeeUsername,
    adminSupportUsername,
    setAdminPreviewMode,
    setMerchantPreviewMode,
    setPreviewAccess,
  } = useSubAccounts();
  const { t } = useTranslation();
  // Demo mode = Pi preview mode. Outside it there is no demo PIN and no bypass:
  // operational access needs a role assigned and verified by the platform.
  const { previewMode, user } = usePiAuth();
  // Mainnet, signed in with Pi: no operators yet, each module is explored in the demo.
  const mainnetExploring = isMainnetBlocked() && !previewMode;
  // Merchant and Rider: "Ingresar" (demo quick access) or "Registrarme"
  // (sign-up request reviewed in /admin). Back returns to "Ingresar".
  const nav = useOmniNavigation();
  const accessTab = nav.screens.includes("register") ? "register" : "login";
  const accessScreen = useAccessScreen();
  const [requestSent, setRequestSent] = useState(false);
  const canRegister = !mainnetExploring && (module === "merchant" || module === "rider");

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
  const pilot = (
    <div className="text-sm">
      <p className="font-semibold">{t("ui.authLoadingScreen.testnetPilot")}</p>
      <p className="mt-1 text-muted-foreground">{t("ui.authLoadingScreen.withApproval")}</p>
      <PilotLink path={`/${module}`} />
    </div>
  );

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
          {nav.canGoBack ? <OmniBackButton /> : (
            <span className="flex size-11 shrink-0 items-center justify-center rounded-full bg-secondary text-primary">
              <Icon className="size-5" aria-hidden="true" />
            </span>
          )}
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-primary">
              {previewMode ? "Demo Local" : t(mainnetExploring ? "mainnet.badge" : "previewAccess.eyebrow")}
            </p>
            <h1 id="preview-access-title" className="text-xl font-bold">
              {t(`previewAccess.titles.${module}`)}
            </h1>
          </div>
        </div>

        {!mainnetExploring && (
          <p className="mb-5 text-sm text-muted-foreground">{t("previewAccess.description")}</p>
        )}
        {closed && (
          <p role="alert" className="mb-4 rounded-xl bg-destructive/10 p-3 text-sm text-destructive">{t("operators.closed")}</p>
        )}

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
                onClick={() => (tab === "register" ? nav.open("register") : nav.close("register"))}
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

        {onStore && (accessScreen === null || accessScreen === "login") && <MyStoreCard closed={closed} onOpen={onStore} />}
        {mainnetExploring ? (
          module !== "admin" && accessScreen === null ? <AccessChoices module={module} />
          : module !== "admin" && accessScreen === "app" ? <AccessApp module={module} />
          : module !== "admin" && accessScreen === "register" ? <MainnetSignup module={module} closed={pilot} onStore={onStore} />
          : (
            <>
              {/* /admin with an account that is not the Propietario's: which one it is, and why it stops here. */}
              {module === "admin" && (
                <p role="status" className="mb-5 rounded-xl bg-pi-gold-100 p-3 text-sm text-pi-violet-900">
                  <bdi className="font-semibold">@{user?.username}</bdi> · {t("operators.errors.forbidden")}
                </p>
              )}
              {pilot}
              <OtherEntry title="Demo Local" text={t("ui.authLoadingScreen.freeAccess")}
                href={`/${module}?demo=1`} action={t("ui.authLoadingScreen.openDemo")} />
            </>
          )
        ) : module !== "admin" && accessTab === "register" ? (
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
              {t("previewAccess.notEnabled")}
            </p>
            {canRegister && (
              <p className="text-xs">
                {t("ui.previewAccessScreen.youCanSendYourSignUpRequest", { value1: t("ui.previewAccessScreen.signUp") })}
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
              placeholder="@username"
              dir="ltr"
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
        {previewMode && isMainnetBlocked() && (
          <OtherEntry title={t("mainnet.badge")} text={t("mainnet.login")}
            href="/" action={t("ui.previewAccessScreen.logIn")} />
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

/** How often an open Merchant or Rider screen asks the server whether it still has its access. */
const ACCESS_CHECK_MS = 30_000;

/**
 * Sign-in and sign-up of Merchant and Rider follow the browser history like
 * their panels: Back returns from the sign-up instead of leaving OmniDrop.
 */
function AccessNavigation({ module, children }: { module: PreviewModule; children: ReactNode }) {
  if (module === "admin") return <>{children}</>;
  return (
    <OmniNavigationProvider module={`${module}-access`} backFromRoot>
      {children}
      <NavigationPrompts exitText="" />
    </OmniNavigationProvider>
  );
}

/** The pilot asks for the key of the account. In Mainnet a merchant opens only the store it signed up. */
function OperatorGate({ module, children }: { module: "merchant" | "rider"; children: ReactNode }) {
  const { user } = usePiAuth();
  const [access, setAccess] = useState<OperatorAccess | null>(() =>
    recallOperator(workStorage(), user?.uid, module, Date.now(), isNativeApp() ? APP_ACCESS_MAX_AGE_MS : undefined),
  );
  const [closed, setClosed] = useState(false);
  const remember = (granted: OperatorAccess) =>
    rememberOperator(workStorage(), user?.uid, module, {
      verified: true,
      role: granted.role,
      employee: granted.employee === true,
      lockedStoreId: granted.lockedStoreId,
      lockedRiderId: granted.lockedRiderId,
    });
  // Revoked in /admin: the open screen closes too. While the server does not
  // answer nothing changes here: it already refuses that account every order.
  useEffect(() => {
    if (!access) return;
    let stopped = false;
    const check = async () => {
      const server = document.visibilityState === "visible" ? await readServerRole() : null;
      if (stopped || !server) return;
      if (stillApproved(access, server)) {
        // In the apps its 30 days start again, like those of the session.
        if (isNativeApp()) remember(access);
        return;
      }
      forgetOperator(workStorage(), module);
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
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [access, module]);
  if (!access) {
    const onAccess = (granted: OperatorAccess) => {
      remember(granted);
      setAccess(granted);
    };
    return (
      <AccessNavigation module={module}>
        {isTestnetEnv() ? (
          <TestnetAccess module={module} closed={closed} onAccess={onAccess} />
        ) : (
          <PreviewAccessScreen
            module={module}
            closed={closed}
            onStore={(lockedStoreId) => onAccess({ verified: true, role: null, lockedStoreId, lockedRiderId: null })}
          />
        )}
      </AccessNavigation>
    );
  }
  return (
    <OperatorAccessContext.Provider value={access}>
      {children}
      <AppUpdate />
      <AlertSetup />
    </OperatorAccessContext.Provider>
  );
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
  const onServer = isTestnetEnv() ? module !== "admin" : isMainnetBlocked() && module === "merchant";
  if (!previewMode && onServer && module !== "admin") {
    return <OperatorGate key={`${user?.uid}:${module}`} module={module}>{children}</OperatorGate>;
  }

  // Real Pi session (no demo mode): no operational panel until roles are
  // verified by the platform; a demo access saved in this browser does not count.
  // Demo mode: the demo access (PIN 1234 or a demo sign-up) opens the module.
  if (!previewMode || previewAccess?.module !== module) {
    return (
      <AccessNavigation module={module}>
        <PreviewAccessScreen key={module} module={module} />
      </AccessNavigation>
    );
  }
  return <>{children}</>;
}
