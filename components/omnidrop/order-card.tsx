import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import {
  Bike,
  ChevronDown,
  Clock,
  MapPin,
  MessageSquare,
  Package,
  ReceiptText,
  Send,
  User,
} from "lucide-react";
import {
  decodeItems,
  getDeliveryEstimate,
  getEstimatedArrivalAt,
  getPrepEstimate,
  isOrderChatOpen,
  ORDER_CHAT_MAX_LENGTH,
  type DeliveryVehicle,
  type Order,
  type OrderChatSender,
} from "@/lib/omnidrop/data";
import { useOmnidrop } from "@/lib/omnidrop/store";
import { Price } from "@/components/omnidrop/price";
import { formatPi } from "@/lib/currency-context";
import { StatusBadge } from "@/components/omnidrop/status-badge";
import { StoreIcon } from "@/components/omnidrop/store-icon";
import { FoodPhoto } from "@/components/omnidrop/store-menu";
import { getStoreCoverPhoto, getStoreTheme } from "@/lib/omnidrop/category-theme";
import { usePlatformConfig } from "@/contexts/platform-config-context";
import { useMerchantOperations } from "@/contexts/merchant-operations-context";
import { useRiderOperations } from "@/contexts/rider-operations-context";
import {
  calculateOmniTokenRewards,
  calculateOrderFinancials,
} from "@/lib/omnidrop/financials";
import { useTranslation } from "@/lib/i18n";
import { formatLocale } from "@/lib/i18n/languages";
import { savedNote } from "@/lib/omnidrop/saved-notes";

function timeAgo(timestamp: number, t: (key: string) => string): string {
  const minutes = Math.max(0, Math.round((Date.now() - timestamp) / 60_000));
  if (minutes < 1) return t("orders.justNow");
  if (minutes < 60) return t("orders.minutesAgo").replace("{count}", String(minutes));
  const hours = Math.round(minutes / 60);
  return t("orders.hoursAgo").replace("{count}", String(hours));
}

/** Name over an order: its store or, for an errand, what it is. */
function orderTitle(order: Order, storeName: string | undefined, t: (key: string) => string): string {
  return order.isCourier ? t("ui.riderMap.expressErrand") : storeName ?? t("orders.storeFallback");
}

/** Top of the customer's order cards, edge to edge in their p-4: the photo of its store (an errand has none), its name, number and state. */
export function OrderCover({ order, showStatus = true }: { order: Order; showStatus?: boolean }) {
  const { getStoreDetails, getStorePhoto } = useMerchantOperations();
  const { t } = useTranslation();
  const store = order.isCourier ? undefined : getStoreDetails(order.storeId);
  return (
    <header data-cover className="relative -mx-4 -mt-4 overflow-hidden bg-linear-to-br from-pi-violet-900 to-pi-violet-700 text-white">
      {store && (
        <span className="absolute inset-0">
          <FoodPhoto
            photo={getStoreCoverPhoto(store.id, store.icon)}
            src={getStorePhoto(store.id)}
            theme={getStoreTheme(store.icon)}
            width={720}
            height={260}
            className="size-full"
            iconClassName="hidden"
            underText
          />
          <span className="absolute inset-0 bg-linear-to-t from-pi-violet-900/95 via-pi-violet-900/55 to-pi-violet-900/25" />
        </span>
      )}
      <div className="relative flex min-h-28 flex-col justify-between gap-3 p-3">
        <div className="flex min-h-6 justify-end">{showStatus && <StatusBadge status={order.status} accent="pi" />}</div>
        <div className="flex items-center gap-2.5">
          {store ? (
            <StoreIcon icon={store.icon} src={getStorePhoto(store.id)} className="size-11 border-2 border-white" />
          ) : (
            <span className="flex size-11 shrink-0 items-center justify-center rounded-xl border-2 border-pi-gold-400 bg-white/10 text-pi-gold-400">
              <Bike className="size-6" aria-hidden="true" />
            </span>
          )}
          <div className="min-w-0">
            <h3 className="text-base font-extrabold leading-tight drop-shadow">{orderTitle(order, store?.name, t)}</h3>
            <p className="text-xs font-medium text-white/90">{t("orders.orderLabel").replace("{id}", order.id)}</p>
          </div>
        </div>
      </div>
    </header>
  );
}

/** Store's preparation estimate and, if reported, the kitchen delay: the rider's "in preparation" list. */
export function PrepEstimateNotice({
  order,
  compact = false,
}: {
  order: Order;
  compact?: boolean;
}) {
  const { t, locale } = useTranslation();
  const estimate = getPrepEstimate(order);
  if (!estimate) return null;
  const readyAt = new Date(estimate.readyAt).toLocaleTimeString(formatLocale(locale), {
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
 * the same calculation as the store list and the cart. Shared by the store's
 * order card and the rider's lists.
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
  const { t, locale } = useTranslation();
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
  const arrivalLabel = new Date(arrivalAt).toLocaleTimeString(formatLocale(locale), {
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
          <span className="ms-1 text-[11px] font-semibold text-pi-gold-700">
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
  const { t, locale } = useTranslation();
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string | null>(null);
  const listRef = useRef<HTMLOListElement | null>(null);
  const messages = order.chatMessages ?? [];
  const open = isOrderChatOpen(order);

  // Keep the newest message in view.
  useEffect(() => {
    const list = listRef.current;
    if (list) list.scrollTop = list.scrollHeight;
  }, [messages.length]);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const result = sendOrderChatMessage(order.id, viewer, draft);
    if (!result.ok) {
      setError(t("orders.chatFailed"));
      return;
    }
    setDraft("");
    setError(null);
    onSent?.();
  }

  const otherName = t(viewer === "rider" ? "ui.orderCard.customer" : "nav.rider");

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
                      ? "rounded-ee-sm bg-pi-violet-600 text-white"
                      : "rounded-es-sm bg-secondary text-foreground"
                  }`}
                >
                  <span className="sr-only">
                    {mine ? (t("ui.orderCard.you")) : otherName}:{" "}
                  </span>
                  <p className="whitespace-pre-wrap break-words">{t(message.text)}</p>
                  <p
                    className={`mt-0.5 text-end text-[10px] tabular-nums ${
                      mine ? "text-pi-violet-100" : "text-muted-foreground"
                    }`}
                  >
                    {!mine && `${otherName} · `}
                    {new Date(message.timestamp).toLocaleTimeString(formatLocale(locale), {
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

/** Each part of the order after the first; right under the cover it needs no line above. */
const PART = "mt-3 border-t border-border pt-3 text-sm [[data-cover]+&]:border-t-0 [[data-cover]+&]:pt-1";

export function OrderCard({
  order,
  showCustomer = true,
  footer,
  accent,
  showStatus = true,
  customerReceipt = false,
}: {
  order: Order;
  showCustomer?: boolean;
  footer?: ReactNode;
  accent?: "pi";
  /** False under the tracking, which already says how the order goes. */
  showStatus?: boolean;
  /** Customer view: the receipt hides the internal merchant/rider/platform split. */
  customerReceipt?: boolean;
}) {
  const { config } = usePlatformConfig();
  const { products, getStoreDetails } = useMerchantOperations();
  const { t } = useTranslation();
  const store = getStoreDetails(order.storeId);
  const lines = decodeItems(order.items, products);
  const financials = calculateOrderFinancials(order, config, products);
  const cancelEvent = [...(order.events ?? [])]
    .reverse()
    .find((event) => event.status === "cancelled");
  const cancelledByAdmin =
    order.status === "cancelled" && cancelEvent?.actor.startsWith("admin_") === true;

  return (
    <article className="overflow-hidden rounded-2xl border border-border bg-card p-4 shadow-sm">
      {accent === "pi" ? <OrderCover order={order} showStatus={showStatus} /> : (
        <header className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 className="text-base font-semibold text-balance">
              {orderTitle(order, store?.name, t)}
            </h3>
            <p className="text-sm text-muted-foreground">
              {t("orders.orderLabel").replace("{id}", order.id)}
            </p>
          </div>
          {showStatus && <StatusBadge status={order.status} />}
        </header>
      )}

      {cancelledByAdmin && (
        <p
          role="status"
          className="mt-3 rounded-xl border border-border bg-secondary/60 px-3 py-2 text-xs"
        >
          <span className="block font-semibold">
            {t("ui.orderCard.supportCancelledThisOrder")}
          </span>
          {savedNote(cancelEvent?.note ?? "", t)}
          {/* Paid with Pi: the note already says it is returned by hand. */}
          {order.mine && !order.payment && ` ${t("ui.orderCard.yourTestPiBalanceWasRefunded")}`}
        </p>
      )}

      {/* An errand has no products: what was asked for. */}
      {order.description && (
        <p className={`break-words ${PART}`}>{order.description}</p>
      )}
      <ul className={`flex flex-col gap-1.5 empty:hidden ${PART}`}>
        {lines.map((line) => (
          <li key={line.productId} className="flex items-start justify-between gap-3">
            <span className="min-w-0">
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
            <Price stacked amount={line.price * line.qty} className="shrink-0 text-end leading-tight" />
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
        {order.isCourier && order.pickupAddress && (
          <div className="flex items-center gap-2">
            <Package className="size-4 shrink-0" aria-hidden="true" />
            <dt className="sr-only">{t("ui.riderMap.from")}</dt>
            <dd className="truncate">{order.pickupAddress}</dd>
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
        <Price stacked amount={financials.totalPi} className="shrink-0 text-end text-base leading-tight" />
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
  const { t } = useTranslation();
  const financials = calculateOrderFinancials(order, config, products);
  const omni = calculateOmniTokenRewards(order);
  const rateLocked = (order.pi_rate_locked ?? order.piExchangeRate) !== undefined;
  const omniRows = [
    { label: t("ui.orderCard.customer"), amount: omni.customer },
    { label: t("ui.orderCard.merchant"), amount: omni.merchant },
    { label: t("nav.rider"), amount: omni.rider },
  ].filter((row) => row.amount > 0);
  // Bloque 5: commission (>= 0) and free-delivery subsidy shown apart.
  const splitRows = [
    { label: t("ui.orderCard.merchant"), amount: financials.splitMerchantPi },
    { label: t("nav.rider"), amount: financials.splitRiderPi },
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
