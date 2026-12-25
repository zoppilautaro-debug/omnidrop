"use client";

import { useEffect } from "react";
import Link from "next/link";
import { AppHeader } from "@/components/omnidrop/app-header";
import { ControlTowerView } from "@/components/omnidrop/control-tower-view";
import { OmnidropProvider } from "@/lib/omnidrop/store";
import { usePiAuth } from "@/contexts/pi-auth-context";
import { useSubAccounts, type AdminPreviewMode } from "@/contexts/subaccount-context";
import { PreviewAccessGate } from "@/components/omnidrop/preview-access-screen";
import { useTranslation } from "@/lib/i18n";
import { isMainnetBlocked, isTestnetEnv } from "@/lib/system-config";
import { MainnetApplications } from "@/components/omnidrop/mainnet-signup";
import { useServerRole } from "@/lib/omnidrop/server-role";
import { DatabaseHealthCard } from "@/components/omnidrop/database-health-card";

function AdminDashboard({
  allowedModes,
  owner = false,
}: {
  allowedModes?: readonly AdminPreviewMode[];
  /** R6: Propietario verified on the server (role admin): shows the database check. */
  owner?: boolean;
}) {
  const { t } = useTranslation();
  return (
    <OmnidropProvider>
      <div className="min-h-dvh bg-background">
        <AppHeader />
        <main className="mx-auto flex max-w-md flex-col gap-4 px-4 pb-8 pt-5">
          <Link
            href="/"
            className="w-fit text-sm font-medium text-primary underline-offset-4 hover:underline"
          >
            {t("legal.privacy.text1")}
          </Link>
          {owner && <DatabaseHealthCard />}
          <ControlTowerView allowedAdminModes={allowedModes} />
        </main>
      </div>
    </OmnidropProvider>
  );
}

/**
 * Bloque 6C: /admin views by the role verified on the server (Pi Testnet;
 * omnidrop_users read fresh through GET /api/session, cookie or Bearer):
 * admin (Propietario) sees the three views; moderator, Moderador Principal
 * and Soporte; support, only Soporte. Any other role stays blocked. The API
 * checks the role again on every action (e.g. only admin writes the
 * platform config; support changes no order).
 */
const OWNER_VIEWS: readonly AdminPreviewMode[] = ["owner", "moderator", "support"];
const MODERATOR_VIEWS: readonly AdminPreviewMode[] = ["moderator", "support"];
const SUPPORT_VIEWS: readonly AdminPreviewMode[] = ["support"];

function adminViewsFor(role: string): readonly AdminPreviewMode[] | null {
  if (role === "admin") return OWNER_VIEWS;
  if (role === "moderator") return MODERATOR_VIEWS;
  if (role === "support") return SUPPORT_VIEWS;
  return null;
}

export default function AdminPage() {
  const { previewMode, user } = usePiAuth();
  const { t } = useTranslation();
  const { adminPreviewMode, setAdminPreviewMode } = useSubAccounts();
  // Real Pi session on the Testnet deploy → the server decides.
  const serverCheck = !previewMode && isTestnetEnv() && user !== null;
  // Mainnet: only the Propietario, and only the early sign-ups.
  const mainnetCheck = !previewMode && isMainnetBlocked() && user !== null;
  const server = useServerRole(serverCheck || mainnetCheck);
  const allowedViews = server.status === "ready" ? adminViewsFor(server.role) : null;

  // Start in the highest view the role allows, never in one above it.
  useEffect(() => {
    if (allowedViews && !allowedViews.includes(adminPreviewMode)) setAdminPreviewMode(allowedViews[0]);
  }, [allowedViews, adminPreviewMode, setAdminPreviewMode]);

  if (mainnetCheck && server.status === "ready" && server.role === "admin") return <MainnetApplications />;

  // Mainnet has no operators yet: the gate offers the demo.
  if (previewMode || isMainnetBlocked()) {
    return (
      <PreviewAccessGate module="admin">
        <AdminDashboard />
      </PreviewAccessGate>
    );
  }

  const adjusting = allowedViews !== null && !allowedViews.includes(adminPreviewMode);
  if (serverCheck && (server.status === "checking" || adjusting)) {
    return (
      <main className="flex min-h-dvh items-center justify-center bg-background px-6">
        <p role="status" className="text-sm text-muted-foreground">
          {t("ui.previewAccessScreen.checkingYourRoleOnTheServer")}
        </p>
      </main>
    );
  }

  if (serverCheck && allowedViews) {
    return <AdminDashboard allowedModes={allowedViews} owner={server.status === "ready" && server.role === "admin"} />;
  }

  return (
    <main className="flex min-h-dvh items-center justify-center bg-background px-6">
      <div className="max-w-md space-y-3 text-center">
        <h1 className="text-2xl font-bold">{t("previewAccess.titles.admin")}</h1>
        <p className="text-sm text-muted-foreground">
          {t("tower.access.server")}
        </p>
        {serverCheck && (
          <p className="text-sm text-muted-foreground">
            {t("tower.access.noRole")}
          </p>
        )}
        <Link
          href="/"
          className="inline-flex rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground"
        >
          {t("legal.privacy.text1")}
        </Link>
      </div>
    </main>
  );
}
