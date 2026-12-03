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
  const { language } = useTranslation();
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
        {es
          ? `Preparación estimada: ${estimate.totalMinutes} min · listo aprox. ${readyAt}`
          : `Estimated preparation: ${estimate.totalMinutes} min · ready approx. ${readyAt}`}
      </p>
      {delayed && (
        <p className="mt-0.5">
          {es
            ? `⚠️ El comercio avisó demora en cocina (+${estimate.delayMinutes} min).`
            : `⚠️ The store reported a kitchen delay (+${estimate.delayMinutes} min).`}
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
  const { language } = useTranslation();
  const es = language === "es";
  const { riderProfiles } = useRiderOperations();
  // Assigned rider's vehicle when known; a bike (slowest) otherwise.
  const estimate = getDeliveryEstimate(
    order,
    vehicle ?? (order.riderId ? riderProfiles[order.riderId]?.vehicle : undefined),
  );
  const vehicleName = {
    bike: es ? "bici" : "bike",
    motorcycle: es ? "moto" : "motorcycle",
    car: es ? "auto" : "car",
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
        {es ? `Llega aprox. ${arrivalLabel}` : `Arrives approx. ${arrivalLabel}`}
        {running && (
          <span className="ml-1 text-[11px] font-semibold text-pi-gold-700">
            {es ? "· se está demorando" : "· running late"}
          </span>
        )}
      </span>
      <span className="block font-semibold">
        {es
          ? `Entrega estimada: ~${estimate.totalMinutes} min · ${estimate.distanceKm} km`
          : `Estimated delivery: ~${estimate.totalMinutes} min · ${estimate.distanceKm} km`}
      </span>
      <span className="block text-[11px] text-muted-foreground">
        {order.isCourier
          ? es
            ? `Mandado sin preparación: viaje ${estimate.travelMinutes} (${vehicleName}) + retiro ${estimate.pickupMinutes} min`
            : `Errand, no preparation: travel ${estimate.travelMinutes} (${vehicleName}) + pickup ${estimate.pickupMinutes} min`
          : es
            ? `Preparación ${estimate.prepMinutes} + viaje ${estimate.travelMinutes} (${vehicleName}) + retiro ${estimate.pickupMinutes} min`
            : `Preparation ${estimate.prepMinutes} + travel ${estimate.travelMinutes} (${vehicleName}) + pickup ${estimate.pickupMinutes} min`}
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
  const { language } = useTranslation();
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

  const otherName = viewer === "rider" ? (es ? "Cliente" : "Customer") : es ? "Rider" : "Rider";

  return (
    <section
      aria-label={es ? "Chat del pedido" : "Order chat"}
      className="flex flex-col gap-2 rounded-xl border border-pi-violet-600/25 bg-white p-3 dark:border-pi-violet-700 dark:bg-pi-violet-900/40"
    >
      <p className="flex items-center gap-1.5 text-xs font-semibold text-pi-violet-900 dark:text-pi-violet-100">
        <MessageSquare className="size-3.5" aria-hidden="true" />
        {viewer === "rider"
          ? es
            ? "Chat con el cliente"
            : "Chat with the customer"
          : es
            ? "Chat con tu rider"
            : "Chat with your rider"}
      </p>
      {messages.length === 0 ? (
        <p className="text-[11px] text-muted-foreground">
          {es ? "Todavía no hay mensajes." : "No messages yet."}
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
                    {mine ? (es ? "Vos" : "You") : otherName}:{" "}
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
              {es ? "Escribí un mensaje" : "Write a message"}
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
              placeholder={es ? "Escribí un mensaje…" : "Write a message…"}
              className="min-w-0 flex-1 rounded-full border border-input bg-background px-3 py-2 text-sm"
            />
            <button
              type="submit"
              disabled={!draft.trim()}
              aria-label={es ? "Enviar" : "Send"}
              className="inline-flex shrink-0 items-center gap-1 rounded-full bg-pi-violet-600 px-3 py-2 text-xs font-semibold text-white hover:bg-pi-violet-700 disabled:opacity-50"
            >
              <Send className="size-3.5" aria-hidden="true" />
              {es ? "Enviar" : "Send"}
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
          {es ? "El chat se cerró con la entrega." : "The chat closed with the delivery."}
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
      ? language === "es"
        ? "Repartidor"
        : "Rider"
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
            {language === "es"
              ? "Soporte canceló este pedido"
              : "Support cancelled this order"}
          </span>
          {cancelEvent?.note}
          {order.mine &&
            (language === "es"
              ? " · Tu saldo Test-Pi fue reembolsado."
              : " · Your Test-Pi balance was refunded.")}
        </p>
      )}

      {showCustomerTracking && order.status !== "cancelled" && (
        <section
          aria-label={language === "es" ? "Seguimiento del pedido" : "Order tracking"}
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
              {language === "es"
                ? "Pedido listo; esperando el retiro del Rider."
                : "Order ready; waiting for rider pickup."}
            </p>
          )}

          {releasedBeforePickup && (
            <p
              role="status"
              className="mt-3 rounded-xl border border-pi-gold-400 bg-pi-gold-100 px-3 py-2 text-xs text-pi-gold-700"
            >
              <span className="block font-semibold">
                {language === "es" ? "🔄 Buscamos otro rider" : "🔄 Finding another rider"}
              </span>
              {language === "es"
                ? "El rider anterior no pudo retirar tu pedido. Sigue listo en el comercio y lo ofrecemos a otro rider."
                : "The previous rider could not pick up your order. It is still ready at the store and offered to another rider."}
            </p>
          )}

          {openOrderTickets.length > 0 && !onTheWay && (
            <p
              role="status"
              className="mt-3 rounded-xl border border-pi-violet-700/30 bg-pi-violet-700/5 px-3 py-2 text-xs text-pi-violet-700"
            >
              <span className="block font-semibold">
                {language === "es"
                  ? "🛟 Soporte revisa un problema con tu pedido"
                  : "🛟 Support is reviewing a problem with your order"}
              </span>
              {language === "es"
                ? "Te avisamos acá cuando se resuelva. Si hace falta cancelar, se reembolsa tu saldo."
                : "We will update you here once it is solved. If it has to be cancelled, your balance is refunded."}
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
                    {language === "es"
                      ? "⚠️ Incidencia operativa en curso"
                      : "⚠️ Operational incident in progress"}
                  </p>
                  <p className="mt-0.5 text-xs">
                    {language === "es"
                      ? "Tu rider reportó un problema con la entrega. Soporte ya lo está revisando y te avisa por aquí."
                      : "Your rider reported a problem with the delivery. Support is already on it and will update you here."}
                  </p>
                </div>
              ) : (
                <p role="status" className="text-center text-sm font-semibold text-pi-violet-700">
                  {language === "es"
                    ? "🚴 El rider está llegando a tu dirección"
                    : "🚴 Your rider is arriving at your address"}
                </p>
              )}
              {order.deliveryPin && (
                <div className="flex flex-col items-center gap-1 rounded-xl border-2 border-pi-violet-700 bg-background px-3 py-3 text-center">
                  <span className="flex items-center gap-1 text-xs font-semibold text-pi-violet-700">
                    <KeyRound className="size-3.5" aria-hidden="true" />
                    {language === "es" ? "Código de entrega" : "Delivery code"}
                  </span>
                  <span className="font-mono text-3xl font-black tracking-[0.3em] tabular-nums">
                    {order.deliveryPin}
                  </span>
                  <span className="text-[11px] text-muted-foreground">
                    {language === "es"
                      ? "Dictáselo al rider solo cuando recibas el pedido."
                      : "Tell it to the rider only when you receive your order."}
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
                    riderLabel={assignedRiderName ?? (language === "es" ? "Repartidor" : "Rider")}
                  />
                </div>
                <p className="mt-1 text-center text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                  {liveLocation
                    ? `${language === "es" ? "Ubicación real del rider" : "Rider live location"} · ${
                        liveAgeMs === null
                          ? language === "es"
                            ? "sin hora"
                            : "no time"
                          : freshnessLabel(liveAgeMs, language)
                      }`
                    : demoMode
                      ? language === "es"
                        ? "Seguimiento simulado (Demo)"
                        : "Simulated tracking (Demo)"
                      : language === "es"
                        ? "Esperando la ubicación del rider"
                        : "Waiting for the rider's location"}
                </p>
              </div>
            </div>
          )}

          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
            <div className="flex min-w-0 items-center gap-2">
              <User className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
              <div className="min-w-0">
                <p className="text-[10px] text-muted-foreground">
                  {language === "es" ? "Repartidor asignado" : "Assigned rider"}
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
                    {language === "es" ? "Buscando repartidor" : "Finding a rider"}
                  </p>
                )}
              </div>
            </div>
            {assignedRider?.kycVerified && (
              <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-pi-gold-400/60 bg-pi-gold-100 px-2 py-1 text-[10px] font-semibold text-pi-violet-900">
                <BadgeCheck className="size-3.5 text-pi-violet-700" aria-hidden="true" />
                {language === "es" ? "Verificado KYC" : "KYC verified"}
              </span>
            )}
          </div>

          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-pi-gold-400/60 bg-pi-gold-100 px-3 py-2">
            <span className="text-xs font-medium text-pi-violet-700">
              {language === "es"
                ? "Al recibir el pedido sumás"
                : "You earn when the order is delivered"}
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
  const { language } = useTranslation();
  const es = language === "es";
  const financials = calculateOrderFinancials(order, config, products);
  const omni = calculateOmniTokenRewards(order);
  const rateLocked = (order.pi_rate_locked ?? order.piExchangeRate) !== undefined;
  const omniRows = [
    { label: es ? "Cliente" : "Customer", amount: omni.customer },
    { label: es ? "Comercio" : "Merchant", amount: omni.merchant },
    { label: "Rider", amount: omni.rider },
  ].filter((row) => row.amount > 0);
  // Bloque 5: commission (>= 0) and free-delivery subsidy shown apart.
  const splitRows = [
    { label: es ? "Comercio" : "Merchant", amount: financials.splitMerchantPi },
    { label: "Rider", amount: financials.splitRiderPi },
    {
      label: es
        ? `Comisión OmniDrop (${financials.commissionPercent}%)`
        : `OmniDrop commission (${financials.commissionPercent}%)`,
      amount: financials.commissionGrossPi,
    },
    ...(financials.deliverySubsidyPi > 0
      ? [
          {
            label: es ? "Subsidio plataforma (envío gratis)" : "Platform subsidy (free delivery)",
            amount: -financials.deliverySubsidyPi,
          },
          { label: es ? "Neto OmniDrop" : "OmniDrop net", amount: financials.platformNetPi },
        ]
      : []),
  ];

  return (
    <details className="group mt-3 rounded-xl border border-pi-violet-700/30 bg-pi-violet-700/5">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-3 py-2.5 text-sm font-semibold text-pi-violet-700">
        <span className="flex items-center gap-1.5">
          <ReceiptText className="size-4" aria-hidden="true" />
          {es ? "Recibo transparente · Pi-ready" : "Transparent receipt · Pi-ready"}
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
              {es ? "Monto en moneda local" : "Amount in local currency"}
            </dt>
            <dd className="font-semibold tabular-nums">
              {formatPi(financials.referenceTotal)}
            </dd>
          </div>
          <div className="flex items-center justify-between gap-3">
            <dt className="text-muted-foreground">
              {rateLocked
                ? es ? "Rate Lock aplicado" : "Rate Lock applied"
                : es ? "Tasa de referencia (sin Rate Lock guardado)" : "Reference rate (no saved Rate Lock)"}
            </dt>
            <dd className="tabular-nums">1 π = {formatPi(financials.piExchangeRate)}</dd>
          </div>
          <div className="flex items-center justify-between gap-3 font-semibold">
            <dt>{es ? "Equivalente en Pi" : "Pi equivalent"}</dt>
            <dd className="tabular-nums">π {formatPi(financials.totalPi)}</dd>
          </div>
        </dl>

        {showInternalSplit && (
        <div>
          <p className="pb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            {es ? "Distribución" : "Split"}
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
              {es
                ? "Envío gratis: la tarifa del Rider la cubre la plataforma con su comisión."
                : "Free delivery: the platform covers the rider fee from its commission."}
            </p>
          )}
          <p className="mt-2 rounded-lg bg-pi-gold-100 px-2 py-1.5 text-[11px] font-medium text-pi-violet-900">
            {es
              ? "Desglose calculado — piloto sin liquidación en Mainnet."
              : "Calculated breakdown — pilot without Mainnet settlement."}
          </p>
        </div>
        )}

        <div>
          <p className="pb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            {es ? "$OMNI acreditados" : "$OMNI credited"}
          </p>
          {omniRows.length === 0 ? (
            <p className="text-xs text-muted-foreground">
              {es ? "Este pedido no sumó $OMNI." : "This order earned no $OMNI."}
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
