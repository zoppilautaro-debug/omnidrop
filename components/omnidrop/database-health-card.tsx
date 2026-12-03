"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { sessionAuthHeaders } from "@/lib/omnidrop/session-client";

/**
 * R6: "Estado de la base de datos" for the Propietario in /admin. Calls
 * /api/health/supabase with the current Pi session and lists in Spanish what
 * SQL is missing (tables, columns, functions). It shows no keys or rows.
 */

interface HealthAnswer {
  ok?: boolean;
  reason?: string;
  message?: string;
  missing?: string[];
  manualChecks?: string[];
}

const REASONS: Record<string, string> = {
  unauthorized: "Tu sesión Pi no se pudo verificar. Cerrá y volvé a abrir OmniDrop.",
  role_forbidden: "Solo el Propietario (admin) puede revisar la base de datos.",
  supabase_not_configured: "El servidor no tiene las variables de Supabase cargadas.",
  users_store_unavailable: "No se pudo leer la tabla de usuarios de Supabase.",
};

export function DatabaseHealthCard() {
  const [checking, setChecking] = useState(false);
  const [answer, setAnswer] = useState<HealthAnswer | null>(null);

  async function check() {
    setChecking(true);
    try {
      const response = await fetch("/api/health/supabase", {
        headers: sessionAuthHeaders(),
        credentials: "same-origin",
        cache: "no-store",
      });
      setAnswer(((await response.json().catch(() => null)) as HealthAnswer | null) ?? { ok: false, reason: `HTTP ${response.status}` });
    } catch {
      setAnswer({ ok: false, reason: "offline" });
    } finally {
      setChecking(false);
    }
  }

  const problem = answer?.reason
    ? (REASONS[answer.reason] ?? (answer.reason === "offline" ? "Sin conexión con OmniDrop." : `No se pudo revisar (${answer.reason}).`))
    : null;

  return (
    <section className="rounded-2xl border border-border bg-card p-4" aria-live="polite">
      <h2 className="text-base font-bold">Estado de la base de datos</h2>
      <p className="mt-1 text-xs text-muted-foreground">
        Revisa en Supabase que estén todas las tablas, columnas y funciones que usa OmniDrop.
      </p>
      <Button type="button" className="mt-3 min-h-11 w-full" onClick={() => void check()} disabled={checking}>
        {checking ? "Revisando…" : "Revisar"}
      </Button>
      {answer && (
        <div className="mt-3 space-y-2 text-sm">
          {problem ? (
            <p className="font-semibold text-red-700">❌ {problem}</p>
          ) : (
            <p className={answer.ok ? "font-semibold text-green-800" : "font-semibold text-red-700"}>
              {answer.ok ? "✅" : "❌"} {answer.message}
            </p>
          )}
          {(answer.missing ?? []).length > 0 && (
            <ul className="list-disc space-y-1 pl-5 text-red-700">
              {answer.missing?.map((line) => <li key={line}>{line}</li>)}
            </ul>
          )}
          {(answer.manualChecks ?? []).map((line) => (
            <p key={line} className="text-xs text-muted-foreground">
              ℹ️ {line}
            </p>
          ))}
        </div>
      )}
    </section>
  );
}
