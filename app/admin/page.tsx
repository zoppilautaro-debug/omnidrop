"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { AppHeader } from "@/components/omnidrop/app-header";
import { ControlTowerView } from "@/components/omnidrop/control-tower-view";
import { OmnidropProvider } from "@/lib/omnidrop/store";
import { usePiAuth } from "@/contexts/pi-auth-context";
import { PreviewAccessGate } from "@/components/omnidrop/preview-access-screen";
import { isTestnetEnv } from "@/lib/system-config";
import { sessionAuthHeaders } from "@/lib/omnidrop/session-client";

function AdminDashboard() {
  return (
    <OmnidropProvider>
      <div className="min-h-dvh bg-background">
        <AppHeader />
        <main className="mx-auto flex max-w-md flex-col gap-4 px-4 pb-8 pt-5">
          <Link
            href="/"
            className="w-fit text-sm font-medium text-primary underline-offset-4 hover:underline"
          >
            Volver a OmniDrop
          </Link>
          <ControlTowerView />
        </main>
      </div>
    </OmnidropProvider>
  );
}

type AdminAccess = "checking" | "admin" | "denied";

/**
 * Bloque 6B: on the Pi Testnet deploy /admin opens only for a verified server
 * session (cookie, or its Bearer copy where Pi Browser blocks the cookie)
 * whose omnidrop_users role is "admin". The role is read fresh from the
 * server; every action inside goes through the API, which checks it again.
 */
function useServerAdminAccess(enabled: boolean): AdminAccess {
  const [access, setAccess] = useState<AdminAccess>("checking");
  useEffect(() => {
    if (!enabled) {
      setAccess("denied");
      return;
    }
    let cancelled = false;
    setAccess("checking");
    void (async () => {
      try {
        const response = await fetch("/api/session", {
          headers: sessionAuthHeaders(),
          credentials: "same-origin",
          cache: "no-store",
        });
        const data = (await response.json().catch(() => null)) as { user?: { role?: unknown } } | null;
        if (!cancelled) setAccess(response.ok && data?.user?.role === "admin" ? "admin" : "denied");
      } catch {
        if (!cancelled) setAccess("denied");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [enabled]);
  return access;
}

export default function AdminPage() {
  const { previewMode, user } = usePiAuth();
  // Bloque 6B: real Pi session on the Testnet deploy → the server decides.
  const serverCheck = !previewMode && isTestnetEnv() && user !== null;
  const access = useServerAdminAccess(serverCheck);

  if (previewMode) {
    return (
      <PreviewAccessGate module="admin">
        <AdminDashboard />
      </PreviewAccessGate>
    );
  }

  if (serverCheck && access === "admin") return <AdminDashboard />;

  if (serverCheck && access === "checking") {
    return (
      <main className="flex min-h-dvh items-center justify-center bg-background px-6">
        <p role="status" className="text-sm text-muted-foreground">
          Verificando el acceso de administrador en el servidor…
        </p>
      </main>
    );
  }

  return (
    <main className="flex min-h-dvh items-center justify-center bg-background px-6">
      <div className="max-w-md space-y-3 text-center">
        <h1 className="text-2xl font-bold">Acceso de Super Admin</h1>
        <p className="text-sm text-muted-foreground">
          Esta consola funciona en Modo Vista Previa local. El acceso de producción
          requiere autorización administrativa en servidor.
        </p>
        {serverCheck && (
          <p className="text-sm text-muted-foreground">
            Tu cuenta Pi no tiene el rol de administrador en el servidor.
          </p>
        )}
        <Link
          href="/"
          className="inline-flex rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground"
        >
          Volver a OmniDrop
        </Link>
      </div>
    </main>
  );
}
