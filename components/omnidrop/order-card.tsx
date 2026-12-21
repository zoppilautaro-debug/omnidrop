import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import dynamic from "next/dynamic";
import {
  BadgeCheck,
  ChevronDown,
  Clock,
  KeyRound,
  MapPin,
  MessageSquare,
  ReceiptText,
  Send,
  User,
} from "lucide-react";
import {
  decodeItems,
  DEMO_RIDERS,
  formatPi,
  getDeliveryEstimate,
  getEstimatedArrivalAt,
  getDemoRiderPosition,
  getPrepEstimate,
  isOrderChatOpen,
  ORDER_CHAT_MAX_LENGTH,
  type DeliveryVehicle,
  type Order,
  type OrderChatSender,
} from "@/lib/omnidrop/data";
import { WEAK_MAX_MS, freshnessLabel, locationAgeMs } from "@/lib/omnidrop/location-freshness";
import { getSupportTicketStatus, useOmnidrop } from "@/lib/omnidrop/store";

// Leaflet needs the browser, so the map loads only on the client.
const TrackingMap = dynamic(
  () => import("@/components/omnidrop/rider-map").then((module) => module.RiderMap),
  { ssr: false, loading: () => <div className="absolute inset-0 animate-pulse bg-secondary" /> },
);
import { Price } from "@/components/omnidrop/price";
import { StatusBadge } from "@/components/omnidrop/status-badge";
import { usePlatformConfig } from "@/contexts/platform-config-context";
import { useMerchantOperations } from "@/contexts/merchant-operations-context";
import { useRiderOperations } from "@/contexts/rider-operations-context";
import {
  calculateOmniTokenRewards,
  calculateOrderFinancials,
} from "@/lib/omnidrop/financials";
import { useTranslation } from "@/lib/i18n";

function timeAgo(timestamp: number, t: (key: string) => string): string {
  const minutes = Math.max(0, Math.round((Date.now() - timestamp) / 60_000));
  if (minutes < 1) return t("orders.justNow");
  if (minutes < 60) return t("orders.minutesAgo").replace("{count}", String(minutes));
  const hours = Math.round(minutes / 60);
  return t("orders.hoursAgo").replace("{count}", String(hours));
}

/**
 * Store's preparation estimate and, if reported, the kitchen delay. Shared by
 * the customer tracking and the rider's "in preparation" list.
 */
export function PrepEstimateNotice({
  order,
  compact = false,
}: {
  order: Order;
  compact?: boolean;
}) {
  const { t, language } = useTranslation();
  const estimate = getPrepEstimate(order);
  if (!estimate) return null;
  const es = language === "es";
  const readyAt = new Date(estimate.readyAt).toLocaleTimeString(es ? "es-AR" : "en-US", {
    hour: "2-digit",
    minute: "2-digit",
  });
  const delayed = estimate.delayMinutes > 0;
  return (
    <div
      role="status"
      className={`${compact ? "mt-1" : "mt-3"} rounded-xl border px-3 py-2 text-xs ${
        delayed
          ? "border-pi-gold-400 bg-pi-gold-100 text-pi-gold-700"
          : "border-border bg-background text-foreground"
      }`}
    >
      <p className="flex items-center gap-1.5 font-semibold">
        <Clock className="size-3.5" aria-hidden="true" />
        {t("ui.orderCard.estimatedPreparationValue1MinReadyApproxValue2", { value1: estimate.totalMinutes, value2: readyAt })}
      </p>
      {delayed && (
        <p className="mt-0.5">
          {t("ui.orderCard.theStoreReportedAKitchenDelayValue1", { value1: estimate.delayMinutes })}
        </p>
      )}
    </div>
  );
}

/**
 * Total delivery estimate (preparation + travel by vehicle + pickup margin),
 * the same calculation as the store list and the cart. Shared by the customer
 * tracking, the store's order card and the rider's lists.
 */
export function DeliveryEstimateNotice({
  order,
  vehicle,
  compact = false,
}: {
  order: Order;
  vehicle?: DeliveryVehicle;
  compact?: boolean;
}) {
  const { t, language } = useTranslation();
  const es = language === "es";
  const { riderProfiles } = useRiderOperations();
  // Assigned rider's vehicle when known; a bike (slowest) otherwise.
  const estimate = getDeliveryEstimate(
    order,
    vehicle ?? (order.riderId ? riderProfiles[order.riderId]?.vehicle : undefined),
  );
  const vehicleName = {
    bike: t("ui.orderCard.bike"),
    motorcycle: t("ui.orderCard.motorcycle"),
    car: t("ui.orderCard.car"),
  }[estimate.vehicle];
  // Clock time: from the store's acceptance (or creation) plus the estimate.
  const arrivalAt = getEstimatedArrivalAt(order, estimate.vehicle);
  const arrivalLabel = new Date(arrivalAt).toLocaleTimeString(es ? "es-AR" : "en-US", {
    hour: "2-digit",
    minute: "2-digit",
  });
  const running =
    order.status !== "delivered" && order.status !== "cancelled" && Date.now() > arrivalAt;
  return (
    <p
      className={`${compact ? "mt-1" : "mt-3"} rounded-xl border border-pi-violet-700/20 bg-pi-violet-700/5 px-3 py-2 text-xs text-pi-violet-700`}
    >
      <span className="block text-sm font-bold">
        {t("ui.orderCard.arrivesApproxValue1", { value1: arrivalLabel })}
        {running && (
          <span className="ml-1 text-[11px] font-semibold text-pi-gold-700">
            {t("ui.orderCard.runningLate")}
          </span>
        )}
      </span>
      <span className="block font-semibold">
        {t("ui.orderCard.estimatedDeliveryValue1MinValue2Km", { value1: estimate.totalMinutes, value2: estimate.distanceKm })}
      </span>
      <span className="block text-[11px] text-muted-foreground">
        {order.isCourier
          ? t("ui.orderCard.errandNoPreparationTravelValue1Value2Pickup", { value1: estimate.travelMinutes, value2: vehicleName, value3: estimate.pickupMinutes })
          : t("ui.orderCard.preparationValue1TravelValue2Value3PickupValue4", { value1: estimate.prepMinutes, value2: estimate.travelMinutes, value3: vehicleName, value4: estimate.pickupMinutes })}
      </span>
    </p>
  );
}

/**
 * Rider–customer chat of an order on the way. The viewer's own messages sit
 * on the right in violet; the other side's on the left. `beforeInput` lets
 * the rider keep quick messages above the text field.
 */
export function OrderChatThread({
  order,
  viewer,
  beforeInput,
  onSent,
}: {
  order: Order;
  viewer: OrderChatSender;
  beforeInput?: ReactNode;
  onSent?: () => void;
}) {
  const { sendOrderChatMessage } = useOmnidrop();
  const { t, language } = useTranslation();
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string | null>(null);
  const listRef = useRef<HTMLOListElement | null>(null);
  const messages = order.chatMessages ?? [];
  const open = isOrderChatOpen(order);
  const es = language === "es";

  // Keep the newest message in view.
  useEffect(() => {
    const list = listRef.current;
    if (list) list.scrollTop = list.scrollHeight;
  }, [messages.length]);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const result = sendOrderChatMessage(order.id, viewer, draft);
    if (!result.ok) {
      setError(
        es
          ? "No se pudo enviar: el chat está abierto solo mientras el pedido está en camino."
          : result.message ?? "Could not send the message.",
      );
      return;
    }
    setDraft("");
    setError(null);
    onSent?.();
  }

  const otherName = viewer === "rider" ? (t("ui.orderCard.customer")) : es ? "Rider" : "Rider";

  return (
    <section
      aria-label={t("ui.orderCard.orderChat")}
      className="flex flex-col gap-2 rounded-xl border border-pi-violet-600/25 bg-white p-3 dark:border-pi-violet-700 dark:bg-pi-violet-900/40"
    >
      <p className="flex items-center gap-1.5 text-xs font-semibold text-pi-violet-900 dark:text-pi-violet-100">
        <MessageSquare className="size-3.5" aria-hidden="true" />
        {viewer === "rider"
          ? t("ui.orderCard.chatWithTheCustomer")
          : t("ui.orderCard.chatWithYourRider")}
      </p>
      {messages.length === 0 ? (
        <p className="text-[11px] text-muted-foreground">
          {t("ui.orderCard.noMessagesYet")}
        </p>
      ) : (
        <ol
          ref={listRef}
          aria-live="polite"
          className="flex max-h-52 flex-col gap-1.5 overflow-y-auto overscroll-contain pr-1"
        >
          {messages.map((message) => {
            const mine = message.sender === viewer;
            return (
              <li key={message.id} className={`flex ${mine ? "justify-end" : "justify-start"}`}>
                <div
                  className={`max-w-[85%] rounded-2xl px-3 py-1.5 text-sm ${
                    mine
                      ? "rounded-br-sm bg-pi-violet-600 text-white"
                      : "rounded-bl-sm bg-secondary text-foreground"
                  }`}
                >
                  <span className="sr-only">
                    {mine ? (t("ui.orderCard.you")) : otherName}:{" "}
                  </span>
                  <p className="whitespace-pre-wrap break-words">{message.text}</p>
                  <p
                    className={`mt-0.5 text-right text-[10px] tabular-nums ${
                      mine ? "text-pi-violet-100" : "text-muted-foreground"
                    }`}
                  >
                    {!mine && `${otherName} · `}
                    {new Date(message.timestamp).toLocaleTimeString(es ? "es-AR" : "en-US", {
                      hour: "2-digit",
                      minute: "2-digit",
                    })}
                  </p>
                </div>
              </li>
            );
          })}
        </ol>
      )}
      {open ? (
        <>
          {beforeInput}
          <form onSubmit={submit} className="flex items-center gap-2">
            <label className="sr-only" htmlFor={`chat-${viewer}-${order.id}`}>
              {t("ui.orderCard.writeAMessage")}
            </label>
            <input
              id={`chat-${viewer}-${order.id}`}
              value={draft}
              maxLength={ORDER_CHAT_MAX_LENGTH}
              autoComplete="off"
              onChange={(event) => {
                setDraft(event.target.value);
                setError(null);
              }}
              placeholder={t("ui.orderCard.writeAMessage2")}
              className="min-w-0 flex-1 rounded-full border border-input bg-background px-3 py-2 text-sm"
            />
            <button
              type="submit"
              disabled={!draft.trim()}
              aria-label={t("ui.orderCard.send")}
              className="inline-flex shrink-0 items-center gap-1 rounded-full bg-pi-violet-600 px-3 py-2 text-xs font-semibold text-white hover:bg-pi-violet-700 disabled:opacity-50"
            >
              <Send className="size-3.5" aria-hidden="true" />
              {t("ui.orderCard.send")}
            </button>
          </form>
          {error && (
            <p role="alert" className="text-[11px] text-destructive">
              {error}
            </p>
          )}
        </>
      ) : (
        <p className="text-[11px] text-muted-foreground">
          {t("ui.orderCard.theChatClosedWithTheDelivery")}
        </p>
      )}
    </section>
  );
}

export function OrderCard({
  order,
  showCustomer = true,
  footer,
  accent,
  showCustomerTracking = false,
  customerReceipt = false,
}: {
  order: Order;
  showCustomer?: boolean;
  footer?: ReactNode;
  accent?: "pi";
  showCustomerTracking?: boolean;
  /** Customer view: the receipt hides the internal merchant/rider/platform split. */
  customerReceipt?: boolean;
}) {
  const { config } = usePlatformConfig();
  const { products, getStoreDetails } = useMerchantOperations();
  const { supportTickets } = useOmnidrop();
  const { riderProfiles, sharedRiderLocations, serverClockOffsetMs, demoMode } = useRiderOperations();
  const { t, language } = useTranslation();
  // Bloque 7A: real shared GPS of the assigned rider, if any (refreshed every 5 s).
  const liveRiderId = order.claimedByRiderId ?? order.riderId;
  const liveLocation = liveRiderId
    ? sharedRiderLocations.find((location) => location.riderId === liveRiderId)
    : undefined;
  // Bloque 1: age on the server clock; refreshed with every 5 s read of the positions.
  const liveAgeMs = liveLocation
    ? locationAgeMs(liveLocation.updatedAt, Date.now() + serverClockOffsetMs)
    : null;
  const store = getStoreDetails(order.storeId);
  const lines = decodeItems(order.items, products);
  const financials = calculateOrderFinancials(order, config, products);
  const assignedRider = order.riderId
    ? DEMO_RIDERS.find((rider) => rider.id === order.riderId)
    : undefined;
  const assignedVehicle = order.riderId
    ? riderProfiles[order.riderId]?.vehicle ?? "bike"
    : undefined;
  const assignedRiderName = assignedRider?.name ??
    (order.riderId
      ? t("ui.orderCard.rider")
      : undefined);
  const expectedOmniReward = calculateOmniTokenRewards({
    ...order,
    status: "delivered",
  }).customer;
  const waitingForPickup = order.status === "ready" && !order.pickedUp;
  const onTheWay = order.status === "ready" && order.pickedUp === true;
  // Exceptions the customer must see: open tickets on this order, a release
  // before pickup, an incident after pickup, or a refund decided by /admin.
  const openOrderTickets = supportTickets.filter(
    (ticket) => ticket.orderId === order.id && getSupportTicketStatus(ticket) !== "resolved",
  );
  const releasedBeforePickup =
    order.status === "ready" &&
    !order.claimed &&
    (order.previousRiderAssignments?.length ?? 0) > 0;
  const incidentAfterPickup = onTheWay && openOrderTickets.length > 0;
  const cancelEvent = [...(order.events ?? [])]
    .reverse()
    .find((event) => event.status === "cancelled");
  const cancelledByAdmin =
    order.status === "cancelled" && cancelEvent?.actor.startsWith("admin_") === true;
  const currentStage =
    order.status === "delivered"
      ? 3
      : order.pickedUp
        ? 2
        : order.status === "preparing" || order.status === "ready"
          ? 1
          : 0;
  const stages =
    language === "es"
      ? ["Recibido", "Preparando", "En camino", "Entregado"]
      : ["Received", "Preparing", "On the way", "Delivered"];

  return (
    <article className="rounded-2xl border border-border bg-card p-4 shadow-sm">
      <header className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="truncate text-base font-semibold text-balance">
            {store?.name ?? t("orders.storeFallback")}
          </h3>
          <p className="text-sm text-muted-foreground">
            {t("orders.orderLabel").replace("{id}", order.id)}
          </p>
        </div>
        <StatusBadge status={order.status} accent={accent} />
      </header>

      {cancelledByAdmin && (
        <p
          role="status"
          className="mt-3 rounded-xl border border-border bg-secondary/60 px-3 py-2 text-xs"
        >
          <span className="block font-semibold">
            {t("ui.orderCard.supportCancelledThisOrder")}
          </span>
          {cancelEvent?.note}
          {order.mine &&
            (t("ui.orderCard.yourTestPiBalanceWasRefunded"))}
        </p>
      )}

      {showCustomerTracking && order.status !== "cancelled" && (
        <section
          aria-label={t("ui.orderCard.orderTracking")}
          className="mt-4 rounded-xl border border-border bg-secondary/30 p-3"
        >
          <div className="relative">
            <div className="absolute left-[12.5%] right-[12.5%] top-3 h-1 rounded-full bg-border" />
            <div
              className="absolute left-[12.5%] top-3 h-1 rounded-full bg-pi-violet-700 transition-[width]"
              style={{ width: `${currentStage * 25}%` }}
            />
            <ol className="relative grid grid-cols-4 gap-1">
              {stages.map((stage, index) => {
                const complete =
                  order.status === "delivered" ||
                  (waitingForPickup ? index <= 1 : index < currentStage);
                const active = !waitingForPickup && index === currentStage;
                return (
                  <li
                    key={stage}
                    className="flex min-w-0 flex-col items-center gap-1 text-center"
                  >
                    <span
                      aria-hidden="true"
                      className={`flex size-6 items-center justify-center rounded-full border text-[10px] font-bold ${
                        complete
                          ? "border-pi-violet-700 bg-pi-violet-700 text-white"
                          : active
                            ? "border-pi-violet-700 bg-background text-pi-violet-700"
                            : "border-border bg-background text-muted-foreground"
                      }`}
                    >
                      {index + 1}
                    </span>
                    <span
                      className={`min-h-7 text-[10px] leading-tight ${
                        complete || active
                          ? "font-semibold text-foreground"
                          : "text-muted-foreground"
                      }`}
                    >
                      {stage}
                    </span>
                  </li>
                );
              })}
            </ol>
          </div>
          {waitingForPickup && (
            <p className="mt-1 text-center text-xs text-muted-foreground">
              {t("ui.orderCard.orderReadyWaitingForRiderPickup")}
            </p>
          )}

          {releasedBeforePickup && (
            <p
              role="status"
              className="mt-3 rounded-xl border border-pi-gold-400 bg-pi-gold-100 px-3 py-2 text-xs text-pi-gold-700"
            >
              <span className="block font-semibold">
                {t("ui.orderCard.findingAnotherRider")}
              </span>
              {t("ui.orderCard.thePreviousRiderCouldNotPickUp")}
            </p>
          )}

          {openOrderTickets.length > 0 && !onTheWay && (
            <p
              role="status"
              className="mt-3 rounded-xl border border-pi-violet-700/30 bg-pi-violet-700/5 px-3 py-2 text-xs text-pi-violet-700"
            >
              <span className="block font-semibold">
                {t("ui.orderCard.supportIsReviewingAProblemWithYour")}
              </span>
              {t("ui.orderCard.weWillUpdateYouHereOnceIt")}
            </p>
          )}

          {order.status !== "delivered" && (
            <DeliveryEstimateNotice order={order} vehicle={assignedVehicle} />
          )}

          {order.status === "preparing" && <PrepEstimateNotice order={order} />}

          {onTheWay && (
            <div className="mt-3 flex flex-col gap-3">
              {incidentAfterPickup ? (
                <div
                  role="status"
                  className="rounded-xl border border-destructive/30 bg-destructive/10 px-3 py-2 text-center text-destructive"
                >
                  <p className="text-sm font-bold">
                    {t("ui.orderCard.operationalIncidentInProgress")}
                  </p>
                  <p className="mt-0.5 text-xs">
                    {t("ui.orderCard.yourRiderReportedAProblemWithThe")}
                  </p>
                </div>
              ) : (
                <p role="status" className="text-center text-sm font-semibold text-pi-violet-700">
                  {t("ui.orderCard.yourRiderIsArrivingAtYourAddress")}
                </p>
              )}
              {order.deliveryPin && (
                <div className="flex flex-col items-center gap-1 rounded-xl border-2 border-pi-violet-700 bg-background px-3 py-3 text-center">
                  <span className="flex items-center gap-1 text-xs font-semibold text-pi-violet-700">
                    <KeyRound className="size-3.5" aria-hidden="true" />
                    {t("ui.orderCard.deliveryCode")}
                  </span>
                  <span className="font-mono text-3xl font-black tracking-[0.3em] tabular-nums">
                    {order.deliveryPin}
                  </span>
                  <span className="text-[11px] text-muted-foreground">
                    {t("ui.orderCard.tellItToTheRiderOnlyWhen")}
                  </span>
                </div>
              )}
              {order.mine && <OrderChatThread order={order} viewer="customer" />}
              <div>
                <div className="relative isolate h-44 overflow-hidden rounded-xl border border-border">
                  <TrackingMap
                    order={order}
                    showOverlay={false}
                    scrollWheelZoom={false}
                    // Bloque 1: the demo position only in demo mode; a real order never shows an invented rider.
                    simulatedRiderLocation={
                      liveLocation ?? (demoMode ? getDemoRiderPosition(order) : null)
                    }
                    riderStale={liveLocation !== undefined && (liveAgeMs === null || liveAgeMs > WEAK_MAX_MS)}
                    riderLabel={assignedRiderName ?? (t("ui.orderCard.rider"))}
                  />
                </div>
                <p className="mt-1 text-center text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                  {liveLocation
                    ? `${t("ui.orderCard.riderLiveLocation")} · ${
                        liveAgeMs === null
                          ? t("ui.orderCard.noTime")
                          : freshnessLabel(liveAgeMs, language)
                      }`
                    : demoMode
                      ? t("ui.orderCard.simulatedTrackingDemo")
                      : t("ui.orderCard.waitingForTheRiderSLocation")}
                </p>
              </div>
            </div>
          )}

          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
            <div className="flex min-w-0 items-center gap-2">
              <User className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
              <div className="min-w-0">
                <p className="text-[10px] text-muted-foreground">
                  {t("ui.orderCard.assignedRider")}
                </p>
                {assignedRiderName ? (
                  <p className="truncate text-sm font-semibold">
                    {assignedRiderName}
                    {assignedVehicle && (
                      <span className="font-normal text-muted-foreground">
                        {" · "}
                        {t(`rider.vehicles.${assignedVehicle}`)}
                      </span>
                    )}
                  </p>
                ) : (
                  <p className="text-sm text-muted-foreground">
                    {t("ui.orderCard.findingARider")}
                  </p>
                )}
              </div>
            </div>
            {assignedRider?.kycVerified && (
              <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-pi-gold-400/60 bg-pi-gold-100 px-2 py-1 text-[10px] font-semibold text-pi-violet-900">
                <BadgeCheck className="size-3.5 text-pi-violet-700" aria-hidden="true" />
                {t("ui.orderCard.kycVerified")}
              </span>
            )}
          </div>

          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-pi-gold-400/60 bg-pi-gold-100 px-3 py-2">
            <span className="text-xs font-medium text-pi-violet-700">
              {t("ui.orderCard.youEarnWhenTheOrderIsDelivered")}
            </span>
            <strong className="whitespace-nowrap text-sm font-black tabular-nums text-pi-violet-700">
              +{expectedOmniReward} $OMNI
            </strong>
          </div>
        </section>
      )}

      <ul className="mt-3 flex flex-col gap-1.5 border-t border-border pt-3 text-sm">
        {lines.map((line) => (
          <li key={line.productId} className="flex items-baseline justify-between gap-3">
            <span className="min-w-0 truncate">
              <span className="font-semibold tabular-nums">{line.qty}x</span>{" "}
              {accent === "pi" && !line.productId.startsWith("custom-")
                ? t(`customer.catalog.products.${line.productId}.name`)
                : line.name}
              <span className="text-muted-foreground">
                {" ("}
                {accent === "pi" && !line.productId.startsWith("custom-")
                  ? t(`customer.catalog.products.${line.productId}.unit`)
                  : line.unit}
                {")"}
              </span>
            </span>
            <Price amount={line.price * line.qty} className="text-muted-foreground" />
          </li>
        ))}
      </ul>

      <dl className="mt-3 flex flex-col gap-1.5 text-sm text-muted-foreground">
        {showCustomer && (
          <div className="flex items-center gap-2">
            <User className="size-4 shrink-0" aria-hidden="true" />
            <dt className="sr-only">{t("orders.customerLabel")}</dt>
            <dd className="truncate">{order.customer}</dd>
          </div>
        )}
        <div className="flex items-center gap-2">
          <MapPin className="size-4 shrink-0" aria-hidden="true" />
          <dt className="sr-only">{t("orders.addressLabel")}</dt>
          <dd className="truncate">{order.address}</dd>
        </div>
        <div className="flex items-center gap-2">
          <Clock className="size-4 shrink-0" aria-hidden="true" />
          <dt className="sr-only">{t("orders.placedLabel")}</dt>
          <dd>{timeAgo(order.createdAt, t)}</dd>
        </div>
      </dl>

      <div className="mt-3 flex items-center justify-between gap-3 border-t border-border pt-3">
        <span className="text-sm text-muted-foreground">
          {t("orders.totalInclDelivery")}
        </span>
        <Price amount={financials.totalPi} className="text-base" />
      </div>
      <p className="mt-1 text-right text-xs text-muted-foreground">
        {t("orders.referenceValue")}: {formatPi(financials.referenceTotal)}
      </p>

      {order.status === "delivered" && (
        <PiReadyReceipt order={order} showInternalSplit={!customerReceipt} />
      )}

      {footer && <div className="mt-3">{footer}</div>}
    </article>
  );
}

/**
 * Transparent receipt of a delivered order: local amount at the locked rate,
 * Pi equivalent, the calculated three-way split and the $OMNI credited.
 * The split is a local calculation; nothing is settled on Mainnet.
 */
function PiReadyReceipt({
  order,
  showInternalSplit = true,
}: {
  order: Order;
  /** False for the customer: the split is internal (shown in /admin). */
  showInternalSplit?: boolean;
}) {
  const { config } = usePlatformConfig();
  const { products } = useMerchantOperations();
  const { t, language } = useTranslation();
  const es = language === "es";
  const financials = calculateOrderFinancials(order, config, products);
  const omni = calculateOmniTokenRewards(order);
  const rateLocked = (order.pi_rate_locked ?? order.piExchangeRate) !== undefined;
  const omniRows = [
    { label: t("ui.orderCard.customer"), amount: omni.customer },
    { label: t("ui.orderCard.merchant"), amount: omni.merchant },
    { label: "Rider", amount: omni.rider },
  ].filter((row) => row.amount > 0);
  // Bloque 5: commission (>= 0) and free-delivery subsidy shown apart.
  const splitRows = [
    { label: t("ui.orderCard.merchant"), amount: financials.splitMerchantPi },
    { label: "Rider", amount: financials.splitRiderPi },
    {
      label: t("ui.orderCard.omnidropCommissionValue1", { value1: financials.commissionPercent }),
      amount: financials.commissionGrossPi,
    },
    ...(financials.deliverySubsidyPi > 0
      ? [
          {
            label: t("ui.orderCard.platformSubsidyFreeDelivery"),
            amount: -financials.deliverySubsidyPi,
          },
          { label: t("ui.orderCard.omnidropNet"), amount: financials.platformNetPi },
        ]
      : []),
  ];

  return (
    <details className="group mt-3 rounded-xl border border-pi-violet-700/30 bg-pi-violet-700/5">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-3 py-2.5 text-sm font-semibold text-pi-violet-700">
        <span className="flex items-center gap-1.5">
          <ReceiptText className="size-4" aria-hidden="true" />
          {t("ui.orderCard.transparentReceiptPiReady")}
        </span>
        <ChevronDown
          className="size-4 transition-transform group-open:rotate-180"
          aria-hidden="true"
        />
      </summary>
      <div className="flex flex-col gap-3 border-t border-pi-violet-700/20 px-3 py-3 text-sm">
        <dl className="grid gap-1">
          <div className="flex items-center justify-between gap-3">
            <dt className="text-muted-foreground">
              {t("ui.orderCard.amountInLocalCurrency")}
            </dt>
            <dd className="font-semibold tabular-nums">
              {formatPi(financials.referenceTotal)}
            </dd>
          </div>
          <div className="flex items-center justify-between gap-3">
            <dt className="text-muted-foreground">
              {rateLocked
                ? t("ui.orderCard.rateLockApplied")
                : t("ui.orderCard.referenceRateNoSavedRateLock")}
            </dt>
            <dd className="tabular-nums">1 π = {formatPi(financials.piExchangeRate)}</dd>
          </div>
          <div className="flex items-center justify-between gap-3 font-semibold">
            <dt>{t("ui.orderCard.piEquivalent")}</dt>
            <dd className="tabular-nums">π {formatPi(financials.totalPi)}</dd>
          </div>
        </dl>

        {showInternalSplit && (
        <div>
          <p className="pb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            {t("ui.orderCard.split")}
          </p>
          <dl className="grid gap-1">
            {splitRows.map((row) => (
              <div key={row.label} className="flex items-center justify-between gap-3">
                <dt>{row.label}</dt>
                <dd className="tabular-nums">π {formatPi(row.amount)}</dd>
              </div>
            ))}
          </dl>
          {order.freeDelivery && (
            <p className="mt-1 text-[11px] text-muted-foreground">
              {t("ui.orderCard.freeDeliveryThePlatformCoversTheRider")}
            </p>
          )}
          <p className="mt-2 rounded-lg bg-pi-gold-100 px-2 py-1.5 text-[11px] font-medium text-pi-violet-900">
            {t("ui.orderCard.calculatedBreakdownPilotWithoutMainnetSettlement")}
          </p>
        </div>
        )}

        <div>
          <p className="pb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            {t("ui.orderCard.omniCredited")}
          </p>
          {omniRows.length === 0 ? (
            <p className="text-xs text-muted-foreground">
              {t("ui.orderCard.thisOrderEarnedNoOMNI")}
            </p>
          ) : (
            <dl className="grid gap-1">
              {omniRows.map((row) => (
                <div key={row.label} className="flex items-center justify-between gap-3">
                  <dt>{row.label}</dt>
                  <dd className="font-semibold tabular-nums text-pi-violet-700">
                    +{row.amount} $OMNI
                  </dd>
                </div>
              ))}
            </dl>
          )}
        </div>
      </div>
    </details>
  );
}
