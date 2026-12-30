"use client";

import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { useOmniNavigation } from "@/contexts/omnidrop-navigation-context";
import { useTranslation } from "@/lib/i18n";
import type { OwnStore } from "@/lib/omnidrop/own-stores";
import { callApi } from "@/lib/omnidrop/session-client";
import type { signupContact } from "@/lib/omnidrop/signup";
import { PILOT_URL } from "@/lib/system-config";
import { LinkWithCopy } from "./mainnet-notice";
import { MyStoreCard, storeStatusText, useMyStore } from "./own-store";
import { ReviewBadge, signupBody, SignupConsent, SignupFields, SignupRows, SignupTerms, SignupWelcome } from "./signup-parts";
import { StoreDecisions, StoreReview, type ReviewedStore, type StoreDecision } from "./store-review";

type Module = "merchant" | "rider";
interface Application { module: Module; status: OwnStore["status"]; submittedAt: string | null }
type ReviewedApplication = Application & ReturnType<typeof signupContact> & {
  uid: string; username: string; name: string; detail: string; store: ReviewedStore | null;
};

const call = (query = "", body?: Record<string, unknown>) => callApi(`/api/applications${query}`, body);

/** A merchant that signed up: its store is already there, and it goes to set it up. */
function StoreWelcome({ onOpen }: { onOpen?: (storeId: string) => void }) {
  const { t } = useTranslation();
  const store = useMyStore();
  return (
    <SignupWelcome
      module="merchant"
      text={t(store ? storeStatusText(store) : "ownStore.created")}
      onStore={store && onOpen ? () => onOpen(store.id) : undefined}
    />
  );
}

/**
 * Early sign-up of a store or rider in Mainnet (/api/applications). While its
 * switch is off, or the server does not answer, it shows `closed` instead.
 */
export function MainnetSignup({ module, closed, onStore }: {
  module: Module;
  closed: ReactNode;
  onStore?: (storeId: string) => void;
}) {
  const { t } = useTranslation();
  const { setHold } = useOmniNavigation();
  const [state, setState] = useState<{ application: Application | null } | "closed" | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let stopped = false;
    call()
      .then(({ data }) => {
        if (stopped) return;
        if (data.open !== true) return setState("closed");
        setState({ application: data.applications.find((item: Application) => item.module === module) ?? null });
      })
      .catch(() => { if (!stopped) setState("closed"); });
    return () => { stopped = true; };
  }, [module]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setError(null);
    try {
      const { status, data } = await call("", { ...signupBody(form), action: "submit", module });
      if (data.ok) {
        setHold("register", null);
        setState({ application: data.application });
      } else {
        const problem = { 401: "signInAgain", 409: "exists", 422: "checkRequest", 429: "wait" }[status];
        setError(problem ? `pilotAccess.${problem}` : "common.notConfirmed");
      }
    } catch {
      setError("common.notConfirmed");
    } finally {
      setBusy(false);
    }
  }

  if (!state) return <p role="status" className="text-sm text-muted-foreground">{t("common.wait")}</p>;
  if (state === "closed") return <>{closed}</>;
  const { application } = state;
  return (
    <section aria-labelledby="mainnet-signup" className="flex flex-col gap-3 text-sm">
      <div className="flex items-center justify-between gap-2">
        <h2 id="mainnet-signup" className="text-lg font-bold">{t("ui.previewAccessScreen.signUp")}</h2>
        {application && <ReviewBadge status={application.status} />}
      </div>
      {application ? (
        application.status === "rejected" ? module === "merchant" && <MyStoreCard />
          : module === "merchant" ? <StoreWelcome onOpen={onStore} />
          : <SignupWelcome module={module} text={t(application.status === "approved" ? "mainnet.preapproved" : "signup.riderSent")} />
      ) : (
        <form onSubmit={submit} onInput={() => setHold("register", "ask")} className="flex flex-col gap-4">
          <p className="rounded-lg bg-pi-gold-100 p-3 text-pi-violet-900">{t("mainnet.early")}</p>
          <SignupFields module={module} />
          <SignupTerms module={module} />
          <SignupConsent owner={module === "merchant"} />
          {error && <p role="alert" className="font-semibold text-destructive">{t(error)}</p>}
          <Button type="submit" disabled={busy} className="min-h-11 w-full">{busy ? "…" : t("signup.sendMerchant")}</Button>
        </form>
      )}
    </section>
  );
}

/** /admin in Mainnet, only for the Propietario: the applications. The server checks the role again. */
export function MainnetApplications() {
  const { t } = useTranslation();
  const [list, setList] = useState<ReviewedApplication[] | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const reload = useCallback(async () => {
    try {
      const { data } = await call("?review=1");
      if (!data.ok) throw new Error();
      setList(data.applications);
      setProblem(null);
    } catch {
      setProblem("common.notConfirmed");
    }
  }, []);
  useEffect(() => void reload(), [reload]);

  async function review(item: ReviewedApplication, decision: StoreDecision, note = "") {
    setBusy(true);
    const answer = await call("", { action: "review", module: item.module, uid: item.uid, decision, name: item.store?.name, note })
      .then(({ data }) => data, () => null);
    await reload();
    if (!answer?.ok) setProblem(answer?.reason === "conflict" ? "operators.errors.changed" : "common.notConfirmed");
    setBusy(false);
  }

  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col gap-4 bg-background px-4 py-6">
      <Link href="/" className="w-fit text-sm font-medium text-primary underline-offset-4 hover:underline">{t("legal.privacy.text1")}</Link>
      <h1 className="text-xl font-bold">{t("operators.title")}</h1>
      <p className="rounded-xl bg-pi-gold-100 p-3 text-sm text-pi-violet-900">{t("mainnet.review")}</p>
      {/* The pilot keeps its own applications. "_top": out of PiNet's frame, as in PilotLink. */}
      <div>
        <LinkWithCopy url={`${PILOT_URL}/admin`} label={`${t("admin.dashboardTitle")} · ${t("ui.appHeader.testnetPilot")}`} target="_top" />
      </div>
      <Button type="button" variant="outline" disabled={busy} className="min-h-11 self-start" onClick={() => void reload()}>
        {t("operators.refresh")}
      </Button>
      {problem && <p role="alert" className="rounded-xl bg-destructive/10 p-3 text-sm text-destructive">{t(problem)}</p>}
      {list === null ? (
        !problem && <p role="status" className="text-sm text-muted-foreground">{t("common.wait")}</p>
      ) : list.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t("operators.nonePending")}</p>
      ) : (
        <ul className="flex flex-col gap-3">
          {/* The ones that wait for an answer go first. The status in the key: an answered card starts again. */}
          {[...list].sort((a, b) => Number(b.status === "pending") - Number(a.status === "pending")).map((item) => (
            <li key={`${item.module}:${item.uid}:${item.status}`} className="flex flex-col gap-2 rounded-xl border border-border bg-card p-3 text-sm">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <p className="min-w-0 break-words font-semibold"><bdi>{item.name}</bdi> · {t(`nav.${item.module}`)}</p>
                <ReviewBadge status={item.status} />
              </div>
              <p className="break-all text-xs text-muted-foreground"><bdi>@{item.username}</bdi></p>
              {item.store && <StoreReview uid={item.uid} store={item.store} />}
              <dl className="grid grid-cols-[fit-content(45%)_1fr] gap-x-3 gap-y-1 text-xs [&>dt]:text-muted-foreground">
                <SignupRows {...item} detail={item.store ? "" : item.detail} />
              </dl>
              {item.module === "merchant" ? (
                <StoreDecisions status={item.status} busy={busy} onDecide={(decision, note) => void review(item, decision, note)} />
              ) : (
                <div className="flex flex-wrap gap-2">
                  {item.status !== "approved" && (
                    <Button type="button" disabled={busy} className="min-h-11 flex-auto" onClick={() => void review(item, "approve")}>{t("admin.approvePromo")}</Button>
                  )}
                  {item.status !== "rejected" && (
                    <Button type="button" variant="outline" disabled={busy} className="min-h-11 flex-auto" onClick={() => void review(item, "reject")}>{t("admin.rejectPromo")}</Button>
                  )}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
