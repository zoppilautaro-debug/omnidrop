"use client";

import Link from "next/link";
import { AppHeader } from "@/components/omnidrop/app-header";
import { ControlTowerView } from "@/components/omnidrop/control-tower-view";
import { OmnidropProvider } from "@/lib/omnidrop/store";
import { usePiAuth } from "@/contexts/pi-auth-context";
import { PreviewAccessGate } from "@/components/omnidrop/preview-access-screen";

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

export default function AdminPage() {
  const { previewMode } = usePiAuth();

  if (!previewMode) {
    return (
      <main className="flex min-h-dvh items-center justify-center bg-background px-6">
        <div className="max-w-md space-y-3 text-center">
          <h1 className="text-2xl font-bold">Acceso de Super Admin</h1>
          <p className="text-sm text-muted-foreground">
            Esta consola funciona en Modo Vista Previa local. El acceso de producción
            requiere autorización administrativa en servidor.
          </p>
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

  return (
    <PreviewAccessGate module="admin">
      <AdminDashboard />
    </PreviewAccessGate>
  );
}
