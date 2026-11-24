"use client";

import { useState, type FormEvent, type ReactNode } from "react";
import { LockKeyhole, ShieldCheck, Store, Truck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { usePiAuth } from "@/contexts/pi-auth-context";
import { useSubAccounts } from "@/contexts/subaccount-context";
import type { PreviewModule } from "@/contexts/subaccount-context";
import { useTranslation } from "@/lib/i18n";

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
  const { t } = useTranslation();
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

  if (previewMode && previewAccess?.module !== module) {
    return <PreviewAccessScreen key={module} module={module} />;
  }
  return <>{children}</>;
}
