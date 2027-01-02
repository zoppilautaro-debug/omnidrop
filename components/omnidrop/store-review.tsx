"use client";

import { useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { useTranslation } from "@/lib/i18n";
import { isOpenStatus, isPublished, photoUrl, STORE_LIMITS, type OwnStore } from "@/lib/omnidrop/own-stores";
import { callApi } from "@/lib/omnidrop/session-client";
import type { Schedule } from "@/lib/omnidrop/store-availability";
import { SIGNUP_INPUT } from "./signup-parts";

/** The own store of a sign-up, as the /admin of the pilot and of Mainnet review it. */
export interface ReviewedStore extends OwnStore {
  id: string;
  schedule: Schedule | null;
  products: number;
  /** It sent a photo, which is only read when the Propietario asks for it. */
  document: boolean;
  /** Version of the photo or logo that the customers see (/api/stores/photo). */
  photo: string | null;
}

export type StoreDecision = "approve" | "reject" | "draft";

/** One line for each group of days with the same hours: "Mon–Fri 08:30–21:00". */
function weekLines({ weekly }: Schedule, locale: string): string[] {
  const day = (index: number) =>
    new Date(Date.UTC(2024, 0, 1 + index)).toLocaleDateString(locale, { weekday: "short", timeZone: "UTC" });
  const groups: { from: number; to: number; hours: string }[] = [];
  weekly.forEach((slots, index) => {
    const hours = slots.map(({ start, end }) => `${start}–${end}`).join(", ");
    const last = groups[groups.length - 1];
    if (last?.hours === hours) last.to = index;
    else groups.push({ from: index, to: index, hours });
  });
  return groups.flatMap(({ from, to, hours }) => (hours ? [`${day(from)}${to > from ? `–${day(to)}` : ""} ${hours}`] : []));
}

/** Everything its merchant loaded. What is missing is said too: it decides whether to publish it. */
export function StoreReview({ uid, store }: { uid: string; store: ReviewedStore }) {
  const { locale, t } = useTranslation();
  const [photo, setPhoto] = useState<{ image: string | null } | "loading" | null>(null);
  const [removal, setRemoval] = useState<"busy" | "failed" | "done" | null>(null);
  const { name, type, address, coordinates, tagline, eta, schedule, products, document, note } = store;
  const point = coordinates && `${coordinates.latitude}/${coordinates.longitude}`;
  const rows: [string, ReactNode][] = [
    [t("signup.storeName"), <bdi key="name" className="font-semibold">{name}</bdi>],
    [t("signup.category"), t(`storeTypes.${type}`)],
    [t("signup.address"), address && <bdi>{address}</bdi>],
    [t("ui.riderMap.pickupPoint"), coordinates && (
      <a
        href={`https://www.openstreetmap.org/?mlat=${coordinates.latitude}&mlon=${coordinates.longitude}#map=18/${point}`}
        target="_blank"
        rel="noopener noreferrer"
        className="font-semibold underline"
      >
        {t("rider.showOnMap")}
      </a>
    )],
    [t("merchant.storeDescription"), tagline && <bdi>{tagline}</bdi>],
    [t("merchant.estimatedTime"), eta && <bdi>{eta}</bdi>],
    [t("storeHours.title"), schedule && (schedule.enabled
      ? weekLines(schedule, locale).map((line) => <bdi key={line} className="block">{line}</bdi>)
      : t("storeHours.manual"))],
    [t("merchant.menuTitle"), products > 0 && t("customer.browse.items", { count: products })],
    [t("ownStore.publicPhoto"), store.photo && removal !== "done" && (
      <span className="flex items-center gap-3">
        {/* eslint-disable-next-line @next/next/no-img-element -- already small, from /api/stores/photo */}
        <img src={photoUrl(store.id, store.photo)} alt="" className="size-20 shrink-0 rounded-xl border border-border object-cover" />
        <button
          type="button"
          disabled={removal === "busy"}
          onClick={() => {
            setRemoval("busy");
            callApi("/api/stores/photo", { id: store.id, image: null })
              .then(({ data }) => setRemoval(data.ok ? "done" : "failed"), () => setRemoval("failed"));
          }}
          className="min-h-11 font-semibold text-destructive underline"
        >
          {t(removal === "failed" ? "common.notConfirmed" : "ui.merchantView.removePhoto")}
        </button>
      </span>
    )],
    [t("ownStore.photo"), document && (
      <button
        type="button"
        disabled={photo !== null && photo !== "loading" && photo.image !== null}
        onClick={() => {
          setPhoto("loading");
          callApi(`/api/stores?document=${encodeURIComponent(uid)}`)
            .then(({ data }) => setPhoto({ image: data.image ?? null }), () => setPhoto({ image: null }));
        }}
        className="font-semibold underline disabled:no-underline"
      >
        {t(photo === "loading" ? "common.wait" : "signup.filePreview")}
      </button>
    )],
  ];
  return (
    <div className="flex flex-col gap-2 rounded-lg bg-pi-violet-50 p-3">
      <dl className="grid grid-cols-[fit-content(45%)_1fr] gap-x-3 gap-y-1.5 text-xs [&>dt]:text-muted-foreground">
        {rows.map(([label, value]) => [
          <dt key={label}>{label}</dt>,
          <dd key={`${label}:`} className="min-w-0 [overflow-wrap:anywhere]">
            {value || <span className="font-semibold text-pi-gold-700">{t("ownStore.missing")}</span>}
          </dd>,
        ])}
      </dl>
      {photo !== null && photo !== "loading" && (photo.image
        // eslint-disable-next-line @next/next/no-img-element -- a data URL that is only shown here
        ? <img src={photo.image} alt={t("ownStore.photo")} className="w-full rounded-lg border border-border" />
        : <p role="alert" className="text-xs text-destructive">{t("common.loadFailed")}</p>)}
      {store.status === "approved" ? (
        <p className="text-xs font-semibold text-pi-violet-700">
          {t(isPublished(store) ? "operators.donePublished" : "operators.doneNoPoint", { name })}
        </p>
      ) : note && (
        <p className="text-xs"><strong>{t("ui.merchantView.reason")}</strong> <bdi className="[overflow-wrap:anywhere]">{note}</bdi></p>
      )}
    </div>
  );
}

/** Publish it, or say no: with a reason if wanted, for good or back to its merchant to be corrected. */
export function StoreDecisions({ status, busy, onDecide }: {
  status: OwnStore["status"];
  busy: boolean;
  onDecide: (decision: StoreDecision, note: string) => void;
}) {
  const { t } = useTranslation();
  const [refusing, setRefusing] = useState(false);
  const [note, setNote] = useState("");
  if (refusing) {
    return (
      <div className="flex flex-col gap-2 rounded-lg border border-destructive/40 bg-destructive/5 p-3">
        <label className="flex flex-col gap-1.5 text-xs font-medium">{t("operators.reason")}
          <textarea rows={2} maxLength={STORE_LIMITS.note} value={note} onChange={(event) => setNote(event.target.value)} className={SIGNUP_INPUT} />
        </label>
        <div className="flex flex-wrap gap-2">
          <Button type="button" disabled={busy} className="h-auto min-h-11 flex-auto whitespace-normal" onClick={() => onDecide("draft", note)}>
            {t("operators.giveBack")}
          </Button>
          <Button type="button" variant="destructive" disabled={busy} className="min-h-11 flex-auto" onClick={() => onDecide("reject", note)}>
            {t("admin.rejectPromo")}
          </Button>
          <Button type="button" variant="outline" disabled={busy} className="min-h-11 flex-auto" onClick={() => setRefusing(false)}>
            {t("ui.appHeader.cancel")}
          </Button>
        </div>
      </div>
    );
  }
  return (
    <div className="flex flex-wrap gap-2">
      {status !== "approved" && (
        <Button type="button" disabled={busy} className="h-auto min-h-11 flex-auto whitespace-normal" onClick={() => onDecide("approve", "")}>
          {t(busy ? "common.saving" : "ui.controlTowerView.approveAndPublish")}
        </Button>
      )}
      {isOpenStatus(status) && (
        <Button type="button" variant="outline" disabled={busy} className="min-h-11 flex-auto" onClick={() => setRefusing(true)}>
          {t("admin.rejectPromo")}
        </Button>
      )}
    </div>
  );
}
