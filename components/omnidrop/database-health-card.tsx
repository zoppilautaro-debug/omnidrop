"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { useTranslation } from "@/lib/i18n";
import { sessionAuthHeaders } from "@/lib/omnidrop/session-client";

/**
 * R6: state of the database for the Propietario in /admin. Calls
 * /api/health/supabase with the current Pi session and lists by name the SQL
 * that is missing (tables, columns, functions). It shows no keys or rows.
 */

interface Probe {
  state: "ok" | "missing" | "error";
  code?: string;
}

interface HealthAnswer {
  ok?: boolean;
  reason?: string;
  connected?: boolean;
  tables?: Record<string, Probe>;
  columns?: (Probe & { table: string; column: string })[];
  functions?: (Probe & { name: string })[];
}

const REASONS: Record<string, string> = {
  unauthorized: "operators.errors.session",
  role_forbidden: "tower.db.ownerOnly",
  supabase_not_configured: "tower.db.notConfigured",
};

/** Not visible through the API: the server cannot check it. */
const MANUAL_INDEX = "omnidrop_payments_live_quote_idx";

function notReady(answer: HealthAnswer): string[] {
  const probes: [string, Probe][] = [
    ...Object.entries(answer.tables ?? {}),
    ...(answer.columns ?? []).map((item): [string, Probe] => [`${item.table}.${item.column}`, item]),
    ...(answer.functions ?? []).map((item): [string, Probe] => [`${item.name}()`, item]),
  ];
  return probes
    .filter(([, probe]) => probe.state !== "ok")
    .map(([name, probe]) => (probe.state === "error" ? `${name} (${probe.code ?? "?"})` : name));
}

export function DatabaseHealthCard() {
  const { t } = useTranslation();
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
      setAnswer((await response.json().catch(() => null)) as HealthAnswer | null ?? {});
    } catch {
      setAnswer({});
    } finally {
      setChecking(false);
    }
  }

  const result = !answer
    ? null
    : answer.reason
      ? (REASONS[answer.reason] ?? "tower.db.offline")
      : answer.ok
        ? "tower.db.ready"
        : answer.connected
          ? "tower.db.missing"
          : "tower.db.offline";
  const missing = answer ? notReady(answer) : [];

  return (
    <section className="rounded-2xl border border-border bg-card p-4" aria-live="polite">
      <h2 className="text-base font-bold">{t("tower.db.title")}</h2>
      <p className="mt-1 text-xs text-muted-foreground">{t("tower.db.about")}</p>
      <Button type="button" className="mt-3 min-h-11 w-full" onClick={() => void check()} disabled={checking}>
        {t(checking ? "ui.merchantView.checking" : "tower.db.check")}
      </Button>
      {result && (
        <div className="mt-3 space-y-2 text-sm">
          <p className={answer?.ok ? "font-semibold text-green-800" : "font-semibold text-red-700"}>
            {answer?.ok ? "✅" : "❌"} {t(result)}
          </p>
          {missing.length > 0 && (
            <ul dir="ltr" className="list-disc space-y-1 pl-5 font-mono text-xs text-red-700">
              {missing.map((name) => <li key={name} className="break-all">{name}</li>)}
            </ul>
          )}
          {answer?.connected && (
            <p className="break-words text-xs text-muted-foreground">
              ℹ️ {t("tower.db.manual", { name: MANUAL_INDEX })}
            </p>
          )}
        </div>
      )}
    </section>
  );
}
