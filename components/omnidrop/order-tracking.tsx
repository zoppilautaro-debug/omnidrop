"use client";

import type { ReactNode } from "react";
import dynamic from "next/dynamic";
import {
  BadgeCheck,
  Bike,
  Car,
  Clock,
  CookingPot,
  KeyRound,
  MessageSquare,
  PackageCheck,
  Store,
  TriangleAlert,
  UserSearch,
  type LucideIcon,
} from "lucide-react";
import { OmniBackButton } from "@/components/omnidrop/omni-back-button";
import { OrderCard, OrderChatThread } from "@/components/omnidrop/order-card";
import { useNow, WaitingNotice } from "@/components/omnidrop/waiting-notice";
import { useRiderOperations } from "@/contexts/rider-operations-context";
import {
  DEMO_RIDERS,
  ON_TIME_MARGIN_MINUTES,
  getDemoRiderPosition,
  getLiveArrival,
  getPrepEstimate,
  getTrackingStage,
  isOrderChatOpen,
  isRiderAtStore,
  type Order,
} from "@/lib/omnidrop/data";
import { calculateOmniTokenRewards } from "@/lib/omnidrop/financials";
import { WEAK_MAX_MS, freshnessLabel, locationAgeMs } from "@/lib/omnidrop/location-freshness";
import { getSupportTicketStatus, useOmnidrop } from "@/lib/omnidrop/store";
import { useTranslation } from "@/lib/i18n";
import { clockRange } from "@/lib/i18n/languages";

// Leaflet needs the browser, so the map loads only on the client.
const TrackingMap = dynamic(
  () => import("@/components/omnidrop/rider-map").then((module) => module.RiderMap),
  { ssr: false, loading: () => <div className="absolute inset-0 animate-pulse bg-secondary" /> },
);

/** What shows of the sliding card before it is pulled up: the rider and the delivery code. */
const CARD_PEEK_PX = 172;
/** The estimate is told in steps of five minutes. */
const CLOCK_STEP_MS = 5 * 60_000;

const riderName = (order: Order, t: (key: string) => string) =>
  DEMO_RIDERS.find(({ id }) => id === order.riderId)?.name ?? t("ui.orderCard.rider");

/** What the customer reads at this moment of the order. */
function stageText(
  order: Order,
  incident: boolean,
  t: (key: string, values?: Record<string, string | number>) => string,
): { Icon: LucideIcon; title: string; note?: string } {
  switch (getTrackingStage(order)) {
    case 3:
      return { Icon: PackageCheck, title: t("status.delivered"), note: t("customer.tracking.deliveredNote") };
    case 2:
      return incident
        ? {
            Icon: TriangleAlert,
            title: t("ui.orderCard.operationalIncidentInProgress"),
            note: t("ui.orderCard.yourRiderReportedAProblemWithThe"),
          }
        : {
            Icon: Bike,
            title: t("customer.tracking.onTheWay", { name: riderName(order, t) }),
            note: t("customer.tracking.onTheWayNote"),
          };
    case 1:
      return {
        Icon: Store,
        // An errand may be picked up at a home: "at the store" is only said of a store.
        title: t(`customer.tracking.${isRiderAtStore(order) && !order.isCourier ? "atStore" : "toStore"}`),
        note: t("customer.tracking.pickupNote"),
      };
  }
  if (order.status === "ready") {
    return order.previousRiderAssignments?.length
      ? {
          Icon: UserSearch,
          title: t("ui.orderCard.findingAnotherRider"),
          note: t("ui.orderCard.thePreviousRiderCouldNotPickUp"),
        }
      : {
          Icon: UserSearch,
          title: t("customer.tracking.findingRider"),
          note: order.isCourier ? undefined : t("ui.orderCard.orderReadyWaitingForRiderPickup"),
        };
  }
  if (order.status === "preparing") {
    const delay = getPrepEstimate(order)?.delayMinutes ?? 0;
    return {
      Icon: CookingPot,
      title: t("customer.tracking.preparing"),
      note: delay > 0
        ? t("ui.orderCard.theStoreReportedAKitchenDelayValue1", { value1: delay })
        : t(`customer.tracking.${order.claimed ? "toStore" : "findingRider"}`),
    };
  }
  return { Icon: Clock, title: t("customer.tracking.waitingStore") };
}

/**
 * The order in four stages, with its estimated time on top: the store prepares
 * it, the rider picks it up, on the way, delivered. In the list and in the
 * tracking screen. `before` goes at the start of its first row.
 */
export function OrderProgress({ order, before }: { order: Order; before?: ReactNode }) {
  const { t, locale } = useTranslation();
  const { supportTickets } = useOmnidrop();
  const { riderProfiles, serverClockOffsetMs } = useRiderOperations();
  const now = useNow() + serverClockOffsetMs;
  const stage = getTrackingStage(order);
  const openTicket = supportTickets.some(
    (ticket) => ticket.orderId === order.id && getSupportTicketStatus(ticket) !== "resolved",
  );
  const { Icon, title, note } = stageText(order, openTicket, t);
  const vehicle = order.riderId ? riderProfiles[order.riderId]?.vehicle : undefined;
  const arrival = getLiveArrival(order, vehicle, now);
  const margin = ON_TIME_MARGIN_MINUTES * 60_000;
  const time =
    stage === 3
      ? order.deliveredAt === undefined ? null : clockRange(locale, order.deliveredAt, order.deliveredAt)
      : clockRange(
          locale,
          Math.floor((arrival.at - margin) / CLOCK_STEP_MS) * CLOCK_STEP_MS,
          Math.ceil((arrival.at + margin) / CLOCK_STEP_MS) * CLOCK_STEP_MS,
        );
  const steps = [
    t("orders.steps.preparing"),
    t("ui.orderCard.assignedRider"),
    t("orders.steps.onTheWay"),
    t("status.delivered"),
  ];

  return (
    <div className="flex flex-col gap-2.5">
      <div className="flex min-h-12 items-center gap-3">
        {before}
        <p className="min-w-0 flex-1">
          {stage < 3 && (
            <span className={`block text-xs font-bold ${arrival.late ? "text-pi-gold-700" : "text-cat-greengrocer-ink"}`}>
              {t(`customer.tracking.${arrival.late ? "late" : "onTime"}`)}
            </span>
          )}
          {time && (
            <>
              <span className="sr-only">{stage < 3 && t("ui.orderCard.arrivesApproxValue1", { value1: time })}</span>
              <strong aria-hidden={stage < 3} className="block text-xl font-extrabold leading-tight tabular-nums">
                {time}
              </strong>
            </>
          )}
        </p>
        <span
          aria-hidden="true"
          className="flex size-11 shrink-0 items-center justify-center rounded-full bg-pi-violet-100 text-pi-violet-700"
        >
          <Icon className="size-6" />
        </span>
      </div>
      <ol className="grid grid-cols-4 gap-1.5">
        {steps.map((step, index) => (
          <li
            key={step}
            aria-current={index === stage ? "step" : undefined}
            className={`relative h-1.5 overflow-hidden rounded-full ${
              index <= stage ? "bg-pi-violet-700" : "bg-border"
            } ${index === stage && stage < 3 ? "order-stage-now" : ""}`}
          >
            <span className="sr-only">{step}</span>
          </li>
        ))}
      </ol>
      <div role="status">
        <p className="font-bold leading-snug">{title}</p>
        {note && (
          <p
            className={`mt-0.5 text-sm leading-snug text-muted-foreground ${
              // Short phones: that room goes to the map it talks about.
              stage === 2 && !openTicket ? "[@media(max-height:699px)]:hidden" : ""
            }`}
          >
            {note}
          </p>
        )}
      </div>
      {openTicket && stage < 2 && (
        <p className="rounded-xl border border-pi-violet-700/30 bg-pi-violet-700/5 px-3 py-2 text-xs text-pi-violet-700">
          <span className="block font-semibold">{t("ui.orderCard.supportIsReviewingAProblemWithYour")}</span>
          {t("ui.orderCard.weWillUpdateYouHereOnceIt")}
        </p>
      )}
      <WaitingNotice order={order} />
    </div>
  );
}

/** Who brings it. On the way, the last thing they wrote and the way into the chat. */
function RiderRow({ order }: { order: Order }) {
  const { t } = useTranslation();
  const { riderProfiles } = useRiderOperations();
  const vehicle = (order.riderId && riderProfiles[order.riderId]?.vehicle) || "bike";
  const VehicleIcon = vehicle === "car" ? Car : Bike;
  const canChat = order.mine && isOrderChatOpen(order);
  const said = order.chatMessages?.filter(({ sender }) => sender === "rider").at(-1);
  return (
    <div className="flex items-center gap-3">
      <span
        aria-hidden="true"
        className="flex size-11 shrink-0 items-center justify-center rounded-full bg-pi-violet-100 text-pi-violet-700"
      >
        <VehicleIcon className="size-6" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="flex items-center gap-1.5 font-bold">
          <span className="min-w-0 truncate">
            <bdi>{riderName(order, t)}</bdi>
            <span className="font-normal text-muted-foreground"> · {t(`rider.vehicles.${vehicle}`)}</span>
          </span>
          {DEMO_RIDERS.find(({ id }) => id === order.riderId)?.kycVerified && (
            <BadgeCheck
              role="img"
              aria-label={t("ui.orderCard.kycVerified")}
              className="size-4 shrink-0 text-pi-violet-700"
            />
          )}
        </p>
        {canChat && (
          <p className={`line-clamp-2 text-sm leading-snug ${said ? "font-semibold" : "text-muted-foreground"}`}>
            {said ? t(said.text) : t("customer.tracking.chatHint")}
          </p>
        )}
      </div>
      {canChat && (
        <button
          type="button"
          // The field scrolls into view by itself when it takes the focus.
          onClick={() => document.getElementById(`chat-customer-${order.id}`)?.focus()}
          aria-label={t("ui.orderCard.chatWithYourRider")}
          className="flex size-11 shrink-0 items-center justify-center rounded-full bg-pi-violet-700 text-white hover:bg-pi-violet-600"
        >
          <MessageSquare className="size-5" aria-hidden="true" />
        </button>
      )}
    </div>
  );
}

/** Only the store, the door and the rider's last known position, under a note that says how real it is. */
function LiveMap({ order }: { order: Order }) {
  const { t } = useTranslation();
  const { sharedRiderLocations, serverClockOffsetMs, demoMode } = useRiderOperations();
  const now = useNow(1_000);
  // Bloque 7A: real shared GPS of the assigned rider, if any (refreshed every 5 s).
  const live = sharedRiderLocations.find(({ riderId }) => riderId === (order.claimedByRiderId ?? order.riderId));
  // Bloque 1: age on the server clock.
  const ageMs = live ? locationAgeMs(live.updatedAt, now + serverClockOffsetMs) : null;
  return (
    <>
      <TrackingMap
        order={order}
        showOverlay={false}
        trackingCoverPx={CARD_PEEK_PX}
        recenterClassName="end-3 top-12"
        // Bloque 1: the demo position only in demo mode; a real order never shows an invented rider.
        simulatedRiderLocation={live ?? (demoMode ? getDemoRiderPosition(order, now) : null)}
        riderStale={live !== undefined && (ageMs === null || ageMs > WEAK_MAX_MS)}
        riderLabel={riderName(order, t)}
      />
      <p className="pointer-events-none absolute inset-x-3 top-3 z-[1100] mx-auto w-fit max-w-full rounded-full bg-card/95 px-3 py-1 text-center text-[11px] font-semibold shadow-sm">
        {live
          ? `${t("ui.orderCard.riderLiveLocation")} · ${ageMs === null ? t("ui.orderCard.noTime") : freshnessLabel(ageMs, t)}`
          : t(demoMode ? "ui.orderCard.simulatedTrackingDemo" : "ui.orderCard.waitingForTheRiderSLocation")}
      </p>
    </>
  );
}

/**
 * The customer's tracking screen. The map appears only while the rider is on
 * the way, behind a card that slides over it with the rider, the delivery code,
 * the chat and the details; before and after, the same card is a plain page.
 */
export function OrderTracking({ order, footer }: { order: Order; footer: ReactNode }) {
  const { t } = useTranslation();
  const stage = getTrackingStage(order);
  const heading = <h2 className="sr-only">{t("ui.orderCard.orderTracking")}</h2>;
  const details = (
    <OrderCard
      order={order}
      showCustomer={false}
      showStatus={order.status === "cancelled"}
      accent="pi"
      customerReceipt
      footer={footer}
    />
  );

  if (order.status === "cancelled") {
    return (
      <section className="flex flex-col gap-4">
        {heading}
        <OmniBackButton />
        {details}
      </section>
    );
  }

  const progress = <OrderProgress order={order} before={<OmniBackButton />} />;
  const reward = stage < 3 && (
    <p className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-pi-gold-400/60 bg-pi-gold-100 px-3 py-2 text-xs font-medium text-pi-violet-700">
      {t("ui.orderCard.youEarnWhenTheOrderIsDelivered")}
      <strong className="whitespace-nowrap text-sm font-black tabular-nums">
        +{calculateOmniTokenRewards({ ...order, status: "delivered" }).customer} $OMNI
      </strong>
    </p>
  );

  if (stage !== 2) {
    return (
      <section className="flex flex-col gap-4">
        {heading}
        <div className="rounded-2xl border border-border bg-card p-4 shadow-sm">{progress}</div>
        {stage < 3 && order.claimed && (
          <div className="rounded-2xl border border-border bg-card p-4 shadow-sm">
            <RiderRow order={order} />
          </div>
        )}
        {reward}
        {details}
      </section>
    );
  }

  return (
    // From the header to the tab bar (69 px): the page keeps 8rem free at the bottom for the cart button.
    <section className="-mx-4 -mb-[calc(8rem-69px)] -mt-5 flex flex-1 flex-col">
      {heading}
      <div className="relative z-10 rounded-b-3xl bg-card px-4 pb-4 pt-3 shadow-md">{progress}</div>
      <div className="relative isolate -mt-5 min-h-[19.5rem] flex-1 overflow-hidden">
        <div className="absolute inset-x-0 bottom-0 top-5">
          <LiveMap order={order} />
          {/* The card is the end of a scroll: it slides over the map, which keeps every touch outside it. */}
          <div className="pointer-events-none absolute inset-0 z-[1200] overflow-y-auto overscroll-contain [scrollbar-width:none]">
            <div aria-hidden="true" style={{ height: `calc(100% - ${CARD_PEEK_PX}px)` }} />
            <div
              data-tracking-card
              className="pointer-events-auto flex min-h-full flex-col gap-3 rounded-t-3xl bg-card px-4 pb-6 pt-2 shadow-[0_-6px_20px_rgb(0_0_0/0.18)]"
            >
              <span aria-hidden="true" className="mx-auto h-1.5 w-10 shrink-0 rounded-full bg-border" />
              <RiderRow order={order} />
              {order.deliveryPin && (
                <div className="flex items-center gap-3 rounded-xl border-2 border-pi-violet-700 px-3 py-2">
                  <KeyRound className="size-5 shrink-0 text-pi-violet-700" aria-hidden="true" />
                  <p className="min-w-0 flex-1 text-xs leading-snug text-muted-foreground">
                    <span className="block font-bold text-pi-violet-700">{t("ui.orderCard.deliveryCode")}</span>
                    {t("ui.orderCard.tellItToTheRiderOnlyWhen")}
                  </p>
                  <span dir="ltr" className="shrink-0 font-mono text-2xl font-black tracking-[0.15em] tabular-nums">
                    {order.deliveryPin}
                  </span>
                </div>
              )}
              {order.mine && <OrderChatThread order={order} viewer="customer" />}
              {reward}
              {details}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
