"use client";

import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from "react";
import {
  AlarmClock,
  BadgeCheck,
  Bell,
  Check,
  ChefHat,
  CircleDollarSign,
  CircleHelp,
  Clock3,
  LayoutDashboard,
  MapPin,
  Megaphone,
  PackageCheck,
  PackageX,
  Plus,
  QrCode,
  Save,
  Star,
  Store,
  Truck,
  Trophy,
  Users,
  Wallet,
} from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import { Button } from "@/components/ui/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { OrderSettlement } from "@/components/omnidrop/order-settlement";
import { Price } from "@/components/omnidrop/price";
import { StatusBadge } from "@/components/omnidrop/status-badge";
import { useMerchantOperations, type MerchantPromotionKind } from "@/contexts/merchant-operations-context";
import { usePlatformConfig } from "@/contexts/platform-config-context";
import { useRiderOperations } from "@/contexts/rider-operations-context";
import { useSubAccounts } from "@/contexts/subaccount-context";
import { useTranslation } from "@/lib/i18n";
import {
  STORES,
  decodeItems,
  type Order,
  type Product,
  type Store as StoreModel,
} from "@/lib/omnidrop/data";
import { calculateOrderFinancials } from "@/lib/omnidrop/financials";
import { useOmnidrop } from "@/lib/omnidrop/store";

type MerchantTab = "orders" | "menu" | "promos" | "dashboard" | "store";

const MERCHANT_TABS: {
  id: MerchantTab;
  labelKey: string;
  Icon: typeof Bell;
}[] = [
  { id: "orders", labelKey: "merchant.tabs.orders", Icon: Bell },
  { id: "menu", labelKey: "merchant.tabs.menu", Icon: ChefHat },
  { id: "promos", labelKey: "merchant.tabs.promos", Icon: Megaphone },
  { id: "dashboard", labelKey: "merchant.tabs.dashboard", Icon: LayoutDashboard },
  { id: "store", labelKey: "merchant.tabs.store", Icon: Store },
];

const INTERMEDIATE_DELIVERIES = 10;
const ADVANCED_DELIVERIES = 50;

function getEtaLimitMinutes(eta: string): number | undefined {
  const values = eta.match(/\d+/g);
  const limit = values ? Number(values[values.length - 1]) : NaN;
  return Number.isFinite(limit) && limit > 0 ? limit : undefined;
}

function getPickupPin(order: Order): string {
  if (order.pickupPin && /^\d{4}$/.test(order.pickupPin)) return order.pickupPin;
  const orderNumber = Number(order.id.replace(/\D/g, "")) || 0;
  return String((orderNumber * 7919) % 10_000).padStart(4, "0");
}

function orderProductName(
  product: Product,
  t: (key: string) => string,
): string {
  return product.id.startsWith("custom-")
    ? product.name
    : t(`customer.catalog.products.${product.id}.name`);
}

function MerchantOrderCard({
  order,
  products,
  store,
  onAccept,
  onMarkReady,
  onCancel,
  counterMode,
  language,
  t,
}: {
  order: Order;
  products: Product[];
  store: StoreModel;
  onAccept: () => void;
  onMarkReady: () => void;
  onCancel: (reason: string) => string | null;
  counterMode: boolean;
  language: "es" | "en";
  t: (key: string) => string;
}) {
  const [cancelReason, setCancelReason] = useState("");
  const [cancelError, setCancelError] = useState<string | null>(null);
  const lines = decodeItems(order.items, products);
  const isReady = order.status === "ready";
  const pickupPin = getPickupPin(order);

  return (
    <article className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-4 shadow-sm">
      <header className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            {t("merchant.orderNumber")}
          </p>
          <h4 className="mt-1 break-all font-mono text-2xl font-black tracking-tight">
            #{order.id}
          </h4>
          <p className="mt-1 truncate text-sm text-muted-foreground">{store.name}</p>
        </div>
        <StatusBadge status={order.status} />
      </header>

      <ul className="flex flex-col gap-1 border-t border-border pt-3 text-sm">
        {lines.map((line) => (
          <li key={line.productId} className="flex items-center justify-between gap-3">
            <span className="min-w-0 truncate">
              <span className="font-semibold tabular-nums">{line.qty}x</span>{" "}
              {line.productId.startsWith("custom-")
                ? line.name
                : t(`customer.catalog.products.${line.productId}.name`)}
            </span>
            {!counterMode && <Price amount={line.price * line.qty} className="text-sm" />}
          </li>
        ))}
      </ul>

      <p className="flex items-center gap-2 text-sm text-muted-foreground">
        <MapPin className="size-4 shrink-0" aria-hidden="true" />
        <span className="truncate">{order.address}</span>
      </p>

      {isReady && (
        <div className="grid grid-cols-[auto_1fr] items-center gap-4 rounded-xl border border-border bg-secondary/50 p-3">
          <div className="rounded-lg bg-white p-2">
            <QRCodeSVG
              value={JSON.stringify({
                type: "omnidrop-pickup",
                orderId: order.id,
                storeId: order.storeId,
                pin: pickupPin,
              })}
              size={112}
              level="M"
              marginSize={1}
              title={t("merchant.pickupQr")}
            />
          </div>
          <div>
            <p className="flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
              <QrCode className="size-4" aria-hidden="true" />
              {t("merchant.pickupQr")}
            </p>
            <p className="mt-2 text-xs text-muted-foreground">{t("merchant.pickupPin")}</p>
            <p className="font-mono text-3xl font-black tracking-[0.2em]">{pickupPin}</p>
            <p className="mt-1 text-xs text-muted-foreground">{t("merchant.giveCodeToRider")}</p>
          </div>
        </div>
      )}

      {!counterMode && <OrderSettlement order={order} role="merchant" />}

      {order.status === "new" && (
        <Button type="button" onClick={onAccept} className="w-full">
          <Check className="size-4" aria-hidden="true" />
          {t("merchant.accept")}
        </Button>
      )}
      {order.status === "preparing" && (
        <Button type="button" onClick={onMarkReady} className="w-full">
          <PackageCheck className="size-4" aria-hidden="true" />
          {t("merchant.markReady")}
        </Button>
      )}
      {(order.status === "new" || order.status === "preparing") && (
        <div className="flex flex-col gap-2">
          <label className="sr-only" htmlFor={`cancel-reason-${order.id}`}>
            {language === "es" ? "Motivo de cancelación" : "Cancellation reason"}
          </label>
          <select
            id={`cancel-reason-${order.id}`}
            value={cancelReason}
            onChange={(event) => {
              setCancelReason(event.target.value);
              setCancelError(null);
            }}
            className="rounded-lg border border-border bg-background px-3 py-2 text-sm"
          >
            <option value="">
              {language === "es" ? "Seleccioná el motivo" : "Select a reason"}
            </option>
            <option value={language === "es" ? "Sin stock" : "Out of stock"}>
              {language === "es" ? "Sin stock" : "Out of stock"}
            </option>
            <option value={language === "es" ? "Local cerrado" : "Store closed"}>
              {language === "es" ? "Local cerrado" : "Store closed"}
            </option>
            <option value={language === "es" ? "Demora excesiva" : "Excessive delay"}>
              {language === "es" ? "Demora excesiva" : "Excessive delay"}
            </option>
          </select>
          <Button
            type="button"
            variant="outline"
            disabled={!cancelReason}
            onClick={() => {
              const error = onCancel(cancelReason);
              setCancelError(error);
            }}
            className="w-full"
          >
            <PackageX className="size-4" aria-hidden="true" />
            {language === "es" ? "Cancelar pedido" : "Cancel order"}
          </Button>
          {cancelError && (
            <p
              role="alert"
              className="text-xs text-destructive"
            >
              {cancelError}
            </p>
          )}
        </div>
      )}
    </article>
  );
}

function Metric({
  label,
  value,
  Icon,
}: {
  label: string;
  value: ReactNode;
  Icon: typeof Bell;
}) {
  return (
    <article className="rounded-xl border border-border bg-card p-3">
      <div className="flex items-start justify-between gap-2">
        <p className="text-xs font-medium text-muted-foreground">{label}</p>
        <Icon className="size-4 shrink-0 text-primary" aria-hidden="true" />
      </div>
      <p className="mt-2 text-xl font-bold tabular-nums">{value}</p>
    </article>
  );
}

export function MerchantView() {
  const {
    orders,
    acceptOrder,
    markReady,
    cancelOrder,
    omni,
    getOmniBalance,
    redeemOmniTokens,
    createSupportTicket,
  } = useOmnidrop();
  const {
    products,
    promotions,
    ready: operationsReady,
    storageError: operationsStorageError,
    addProduct,
    setProductInStock,
    addPromotion,
    updateStoreDetails,
    getStoreDetails,
    isProductInStock,
  } = useMerchantOperations();
  const {
    config,
    ready: configReady,
    isActorActive,
    setActorActive,
    storageError: configStorageError,
  } = usePlatformConfig();
  const { incidents } = useRiderOperations();
  const {
    merchantEmployeeUsername,
    ready: subAccountsReady,
    error: subAccountError,
    saveMerchantEmployee,
    merchantPreviewMode: merchantView,
    setMerchantPreviewMode,
    previewAccess,
  } = useSubAccounts();
  const { language, t } = useTranslation();
  const [storeId, setStoreId] = useState(STORES[0].id);
  const [tab, setTab] = useState<MerchantTab>("dashboard");
  const [productName, setProductName] = useState("");
  const [productUnit, setProductUnit] = useState("");
  const [productPrice, setProductPrice] = useState("");
  const [productFormError, setProductFormError] = useState(false);
  const [promotionTitle, setPromotionTitle] = useState("");
  const [promotionKind, setPromotionKind] = useState<MerchantPromotionKind>("discount");
  const [promotionDiscount, setPromotionDiscount] = useState("10");
  const [promotionFormError, setPromotionFormError] = useState(false);
  const [storeForm, setStoreForm] = useState({
    name: "",
    tagline: "",
    eta: "",
    address: "",
  });
  const [storeFormError, setStoreFormError] = useState(false);
  const [storeSaved, setStoreSaved] = useState(false);
  const [helpResult, setHelpResult] = useState<"sent" | "failed" | null>(null);
  const [clockNow, setClockNow] = useState(() => Date.now());
  const [employeeUsername, setEmployeeUsername] = useState("");
  const [employeeSaveResult, setEmployeeSaveResult] = useState<
    "saved" | "failed" | null
  >(null);
  const [omniRewardMessage, setOmniRewardMessage] = useState<string | null>(null);

  const stores = STORES.flatMap((baseStore) => {
    const store = getStoreDetails(baseStore.id);
    return store ? [store] : [];
  });
  const activeStore = getStoreDetails(storeId) ?? stores[0];
  const inStoreOrders = useMemo(
    () => orders
      .filter((order) => order.storeId === storeId)
      .sort((a, b) => b.createdAt - a.createdAt),
    [orders, storeId],
  );
  const newOrders = inStoreOrders.filter((order) => order.status === "new");
  const preparingOrders = inStoreOrders.filter((order) => order.status === "preparing");
  const readyOrders = inStoreOrders.filter((order) => order.status === "ready");
  const deliveredOrders = inStoreOrders.filter((order) => order.status === "delivered");
  const cancellationCount = incidents.filter(
    (incident) =>
      incident.type === "cancellation" &&
      incident.orderId &&
      inStoreOrders.some((order) => order.id === incident.orderId),
  ).length;
  const etaLimitMinutes = getEtaLimitMinutes(activeStore?.eta ?? "");
  const delayedOrderCount = inStoreOrders.filter(
    (order) =>
      order.delayed === true ||
      (etaLimitMinutes !== undefined &&
        order.status !== "delivered" &&
        clockNow - order.createdAt > etaLimitMinutes * 60_000),
  ).length;
  const deliveredCount = deliveredOrders.length;
  const partnerLevel =
    deliveredCount >= ADVANCED_DELIVERIES
      ? "advanced"
      : deliveredCount >= INTERMEDIATE_DELIVERIES
        ? "intermediate"
        : "beginner";
  const nextLevelTarget =
    partnerLevel === "beginner"
      ? INTERMEDIATE_DELIVERIES
      : partnerLevel === "intermediate"
        ? ADVANCED_DELIVERIES
        : null;
  const levelProgress =
    partnerLevel === "advanced"
      ? 100
      : partnerLevel === "intermediate"
        ? ((deliveredCount - INTERMEDIATE_DELIVERIES) /
            (ADVANCED_DELIVERIES - INTERMEDIATE_DELIVERIES)) *
          100
        : (deliveredCount / INTERMEDIATE_DELIVERIES) * 100;
  const today = new Date().toDateString();
  const todayOrders = inStoreOrders.filter(
    (order) => new Date(order.createdAt).toDateString() === today,
  );
  const calculateNet = (ordersForStore: Order[]) =>
    ordersForStore.reduce(
      (sum, order) =>
        sum + calculateOrderFinancials(order, config, products).merchantNetPi,
      0,
    );
  const todayNet = calculateNet(todayOrders);
  const totalNet = calculateNet(inStoreOrders);
  const merchantRoleKey = `merchant_${storeId}`;
  const merchantOmniBalance = getOmniBalance(merchantRoleKey);
  const storeFeaturedUntil =
    omni.benefits[merchantRoleKey]?.storeFeaturedUntil ?? null;
  const menuProducts = products.filter((product) => product.storeId === storeId);
  const storePromotions = promotions.filter((promotion) => promotion.storeId === storeId);
  const visibleTabs =
    merchantView === "counter"
      ? MERCHANT_TABS.filter(({ id }) => id === "orders")
      : MERCHANT_TABS;
  const isEmployeeAccount =
    previewAccess?.module === "merchant" &&
    previewAccess.accessLevel === "employee";

  useEffect(() => {
    if (!activeStore) return;
    setStoreForm({
      name: activeStore.name,
      tagline: activeStore.tagline,
      eta: activeStore.eta,
      address: activeStore.address,
    });
    setStoreFormError(false);
    setStoreSaved(false);
  }, [activeStore?.address, activeStore?.eta, activeStore?.name, activeStore?.tagline, storeId]);

  useEffect(() => {
    const intervalId = window.setInterval(() => setClockNow(Date.now()), 60_000);
    return () => window.clearInterval(intervalId);
  }, []);

  useEffect(() => {
    setTab(merchantView === "counter" ? "orders" : "dashboard");
  }, [merchantView]);

  useEffect(() => {
    if (subAccountsReady) {
      setEmployeeUsername(merchantEmployeeUsername ?? "");
    }
  }, [merchantEmployeeUsername, subAccountsReady]);

  function submitProduct(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const parsedPrice = Number(productPrice);
    if (!productName.trim() || !productUnit.trim() || !Number.isFinite(parsedPrice) || parsedPrice <= 0) {
      setProductFormError(true);
      return;
    }
    try {
      addProduct({
        storeId,
        name: productName,
        unit: productUnit,
        price: parsedPrice,
      });
      setProductName("");
      setProductUnit("");
      setProductPrice("");
      setProductFormError(false);
    } catch (error) {
      console.error("Could not add merchant product:", error);
      setProductFormError(true);
    }
  }

  function submitPromotion(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const discountPercent = Number(promotionDiscount);
    if (
      !promotionTitle.trim() ||
      (promotionKind === "discount" &&
        (!Number.isFinite(discountPercent) || discountPercent < 1 || discountPercent > 90))
    ) {
      setPromotionFormError(true);
      return;
    }
    try {
      addPromotion({
        storeId,
        title: promotionTitle,
        kind: promotionKind,
        ...(promotionKind === "discount" ? { discountPercent } : {}),
      });
      setPromotionTitle("");
      setPromotionFormError(false);
    } catch (error) {
      console.error("Could not save merchant promotion:", error);
      setPromotionFormError(true);
    }
  }

  function saveStoreDetails(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    try {
      updateStoreDetails(storeId, storeForm);
      setStoreSaved(true);
      setStoreFormError(false);
    } catch (error) {
      console.error("Could not update merchant store details:", error);
      setStoreFormError(true);
      setStoreSaved(false);
    }
  }

  function requestMerchantHelp() {
    const result = createSupportTicket({
      source: "merchant",
      category: "merchant.helpTicketCategory",
      issue: "merchant.helpTicketIssue",
      details: t("merchant.helpTicketDetails"),
      storeId,
    });
    setHelpResult(result.ok ? "sent" : "failed");
  }

  function redeemMerchantReward(
    amount: number,
    rewardType: "commission_discount" | "store_feature",
  ) {
    const label =
      rewardType === "commission_discount"
        ? language === "es"
          ? "Bonificación de comisión"
          : "Commission bonus"
        : language === "es"
          ? "Destacar local en portada"
          : "Feature store on home";
    const result = redeemOmniTokens({
      roleKey: merchantRoleKey,
      amount,
      rewardType,
      label,
    });
    setOmniRewardMessage(
      result.ok
        ? language === "es"
          ? "Canje aplicado."
          : "Reward redeemed."
        : language === "es"
          ? "No se pudo canjear."
          : result.message ?? "Could not redeem reward.",
    );
  }

  function saveMerchantEmployeeAccount(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const saved = saveMerchantEmployee(employeeUsername);
    setEmployeeSaveResult(saved ? "saved" : "failed");
    if (saved && !employeeUsername.trim().startsWith("@")) {
      setEmployeeUsername(`@${employeeUsername.trim()}`);
    }
  }

  function switchMerchantView(view: "owner" | "counter") {
    if (isEmployeeAccount && view === "owner") return;
    setMerchantPreviewMode(view);
    setTab(view === "counter" ? "orders" : "dashboard");
  }

  function renderOrderSection(
    titleKey: string,
    sectionOrders: Order[],
    emptyKey: string,
  ) {
    if (!activeStore) return null;
    return (
      <section className="flex flex-col gap-3">
        <h3 className="text-sm font-bold uppercase tracking-wide text-muted-foreground">
          {t(titleKey)} <span className="tabular-nums">({sectionOrders.length})</span>
        </h3>
        {sectionOrders.length === 0 ? (
          <p className="rounded-xl border border-dashed border-border px-4 py-5 text-center text-sm text-muted-foreground">
            {t(emptyKey)}
          </p>
        ) : (
          sectionOrders.map((order) => (
            <MerchantOrderCard
              key={order.id}
              order={order}
              products={products}
              store={activeStore}
              onAccept={() => acceptOrder(order.id)}
              onMarkReady={() => markReady(order.id)}
              onCancel={(reason) => {
                const result = cancelOrder(
                  order.id,
                  reason,
                  `merchant_${storeId}`,
                );
                return result.ok
                  ? null
                  : language === "es"
                    ? "No se pudo cancelar el pedido."
                    : result.message ?? "Could not cancel order.";
              }}
              counterMode={merchantView === "counter"}
              language={language}
              t={t}
            />
          ))
        )}
      </section>
    );
  }

  if (!activeStore) {
    return <p role="status" className="py-12 text-center text-muted-foreground">{t("merchant.noStores")}</p>;
  }

  return (
    <div className="flex flex-col gap-5">
      {(operationsStorageError || configStorageError) && (
        <p role="alert" className="rounded-xl border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">
          {operationsStorageError ? t("merchant.storageError") : t("merchant.configError")}
        </p>
      )}

      {!isActorActive(storeId) && (
        <div
          role="status"
          className="flex items-center gap-2 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2.5 text-sm text-amber-950 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-100"
        >
          <Store className="size-4 shrink-0" aria-hidden="true" />
          <p>{t("merchant.closedNotice")}</p>
        </div>
      )}

      <header className="flex flex-col gap-3">
        <div className="flex items-center gap-2">
          <Store className="size-5 text-primary" aria-hidden="true" />
          <label className="sr-only" htmlFor="merchant-store-select">{t("merchant.activeStore")}</label>
          <select
            id="merchant-store-select"
            value={storeId}
            onChange={(event) => {
              setStoreId(event.target.value);
              setHelpResult(null);
            }}
            className="min-w-0 flex-1 rounded-xl border border-border bg-card px-3 py-2.5 text-base font-semibold"
          >
            {stores.map((store) => (
              <option key={store.id} value={store.id}>{store.name}</option>
            ))}
          </select>
          {activeStore.kycVerified && (
            <span className="flex shrink-0 items-center gap-1 rounded-full bg-primary/10 px-2 py-1 text-[10px] font-semibold text-primary">
              <BadgeCheck className="size-3.5" aria-hidden="true" />
              {language === "es" ? "Comercio Verificado KYC" : "KYC-Verified Store"}
            </span>
          )}
          {merchantView === "owner" && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={requestMerchantHelp}
              className="shrink-0 gap-1.5 px-2.5"
            >
              <CircleHelp className="size-4" aria-hidden="true" />
              {t("merchant.help")}
            </Button>
          )}
        </div>
        {!isEmployeeAccount && (
          <div
            role="group"
            aria-label={t("merchant.previewView")}
            className="grid grid-cols-2 gap-2"
          >
            <Button
              type="button"
              size="sm"
              variant={merchantView === "owner" ? "default" : "outline"}
              onClick={() => switchMerchantView("owner")}
            >
              <Store className="size-4" aria-hidden="true" />
              {t("merchant.ownerView")}
            </Button>
            <Button
              type="button"
              size="sm"
              variant={merchantView === "counter" ? "default" : "outline"}
              onClick={() => switchMerchantView("counter")}
            >
              <Users className="size-4" aria-hidden="true" />
              {merchantEmployeeUsername
                ? `${t("merchant.counterView")} (${merchantEmployeeUsername})`
                : t("merchant.counterView")}
            </Button>
          </div>
        )}
        <button
          type="button"
          role="switch"
          aria-checked={isActorActive(storeId)}
          disabled={!configReady}
          onClick={() => setActorActive(storeId, !isActorActive(storeId))}
          className="flex items-center justify-between rounded-xl border border-border bg-card px-4 py-3 text-left disabled:cursor-not-allowed disabled:opacity-60"
        >
          <span className="font-semibold">
            {isActorActive(storeId) ? t("merchant.storeOpen") : t("merchant.storePaused")}
          </span>
          <span
            aria-hidden="true"
            className={`relative h-6 w-11 rounded-full transition-colors ${
              isActorActive(storeId) ? "bg-primary" : "bg-muted"
            }`}
          >
            <span
              className={`absolute top-1 size-4 rounded-full bg-white transition-transform ${
                isActorActive(storeId) ? "translate-x-6" : "translate-x-1"
              }`}
            />
          </span>
        </button>
        <div className={`grid gap-2 ${merchantView === "counter" ? "grid-cols-2" : "grid-cols-3"}`}>
          <Metric label={t("merchant.metrics.newOrders")} value={newOrders.length} Icon={Bell} />
          <Metric label={t("merchant.metrics.preparing")} value={preparingOrders.length} Icon={Clock3} />
          {merchantView === "owner" && (
            <Metric
              label={t("merchant.metrics.todayNet")}
              value={<Price amount={todayNet} className="text-base" />}
              Icon={CircleDollarSign}
            />
          )}
        </div>
        {merchantView === "owner" && helpResult && (
          <p
            role={helpResult === "sent" ? "status" : "alert"}
            className={`text-sm ${
              helpResult === "sent" ? "text-muted-foreground" : "text-destructive"
            }`}
          >
            {t(helpResult === "sent" ? "merchant.helpSent" : "merchant.helpFailed")}
          </p>
        )}
      </header>

      {tab === "orders" && (
        <div className="flex flex-col gap-5">
          {renderOrderSection("merchant.sections.new", newOrders, "merchant.sections.emptyNew")}
          {renderOrderSection("merchant.sections.preparing", preparingOrders, "merchant.sections.emptyPreparing")}
          {renderOrderSection("merchant.sections.ready", readyOrders, "merchant.sections.emptyReady")}
          {deliveredOrders.length > 0 &&
            renderOrderSection("merchant.sections.delivered", deliveredOrders, "merchant.sections.emptyDelivered")}
        </div>
      )}

      {tab === "menu" && (
        <section className="flex flex-col gap-4">
          <div>
            <h2 className="text-xl font-bold">{t("merchant.menuTitle")}</h2>
            <p className="text-sm text-muted-foreground">{t("merchant.menuDescription")}</p>
          </div>
          {menuProducts.length === 0 ? (
            <Empty className="rounded-2xl border border-dashed border-border">
              <EmptyHeader>
                <EmptyTitle>{t("merchant.menuEmpty")}</EmptyTitle>
                <EmptyDescription>{t("merchant.menuEmptyDescription")}</EmptyDescription>
              </EmptyHeader>
            </Empty>
          ) : (
            <ul className="flex flex-col gap-2">
              {menuProducts.map((product) => {
                const inStock = isProductInStock(product.id);
                const name = orderProductName(product, t);
                return (
                  <li key={product.id} className="flex items-center justify-between gap-3 rounded-xl border border-border bg-card p-3">
                    <div className="min-w-0">
                      <p className="truncate font-semibold">{name}</p>
                      <p className="text-sm text-muted-foreground">{product.unit}</p>
                      <Price amount={product.price} className="text-sm" />
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      variant={inStock ? "default" : "outline"}
                      aria-pressed={inStock}
                      disabled={!operationsReady}
                      onClick={() => setProductInStock(product.id, !inStock)}
                    >
                      {inStock ? t("merchant.inStock") : t("merchant.paused")}
                    </Button>
                  </li>
                );
              })}
            </ul>
          )}
          <form onSubmit={submitProduct} className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-4">
            <h3 className="font-bold">{t("merchant.addProduct")}</h3>
            <label className="flex flex-col gap-1 text-sm font-medium">
              {t("merchant.productName")}
              <input
                required
                maxLength={80}
                value={productName}
                onChange={(event) => setProductName(event.target.value)}
                className="rounded-lg border border-border bg-background px-3 py-2"
              />
            </label>
            <div className="grid grid-cols-2 gap-3">
              <label className="flex flex-col gap-1 text-sm font-medium">
                {t("merchant.productUnit")}
                <input
                  required
                  maxLength={30}
                  value={productUnit}
                  onChange={(event) => setProductUnit(event.target.value)}
                  className="rounded-lg border border-border bg-background px-3 py-2"
                />
              </label>
              <label className="flex flex-col gap-1 text-sm font-medium">
                {t("merchant.productPrice")}
                <input
                  required
                  type="number"
                  min="0.01"
                  step="0.01"
                  value={productPrice}
                  onChange={(event) => setProductPrice(event.target.value)}
                  className="rounded-lg border border-border bg-background px-3 py-2"
                />
              </label>
            </div>
            {productFormError && <p role="alert" className="text-sm text-destructive">{t("merchant.invalidProduct")}</p>}
            <Button type="submit" disabled={!operationsReady}>
              <Plus className="size-4" aria-hidden="true" />
              {t("merchant.addProduct")}
            </Button>
          </form>
        </section>
      )}

      {tab === "promos" && (
        <section className="flex flex-col gap-4">
          <div>
            <h2 className="text-xl font-bold">{t("merchant.promosTitle")}</h2>
            <p className="text-sm text-muted-foreground">{t("merchant.promosDescription")}</p>
          </div>
          <form onSubmit={submitPromotion} className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-4">
            <label className="flex flex-col gap-1 text-sm font-medium">
              {t("merchant.promoTitle")}
              <input
                required
                maxLength={80}
                value={promotionTitle}
                onChange={(event) => setPromotionTitle(event.target.value)}
                className="rounded-lg border border-border bg-background px-3 py-2"
              />
            </label>
            <label className="flex flex-col gap-1 text-sm font-medium">
              {t("merchant.promoType")}
              <select
                value={promotionKind}
                onChange={(event) => setPromotionKind(event.target.value as MerchantPromotionKind)}
                className="rounded-lg border border-border bg-background px-3 py-2"
              >
                <option value="discount">{t("merchant.discountOffer")}</option>
                <option value="free_delivery">{t("merchant.freeDeliveryOffer")}</option>
              </select>
            </label>
            {promotionKind === "discount" && (
              <label className="flex flex-col gap-1 text-sm font-medium">
                {t("merchant.discountPercent")}
                <input
                  required
                  type="number"
                  min="1"
                  max="90"
                  step="1"
                  value={promotionDiscount}
                  onChange={(event) => setPromotionDiscount(event.target.value)}
                  className="rounded-lg border border-border bg-background px-3 py-2"
                />
              </label>
            )}
            {promotionFormError && <p role="alert" className="text-sm text-destructive">{t("merchant.invalidPromotion")}</p>}
            <Button type="submit" disabled={!operationsReady}>
              <Megaphone className="size-4" aria-hidden="true" />
              {t("merchant.createProposal")}
            </Button>
          </form>
          <h3 className="text-sm font-bold uppercase tracking-wide text-muted-foreground">
            {t("merchant.savedProposals")} ({storePromotions.length})
          </h3>
          {storePromotions.length === 0 ? (
            <p className="rounded-xl border border-dashed border-border p-4 text-sm text-muted-foreground">
              {t("merchant.noPromotions")}
            </p>
          ) : (
            <ul className="flex flex-col gap-2">
              {storePromotions.map((promotion) => (
                <li key={promotion.id} className="flex items-center justify-between gap-3 rounded-xl border border-border bg-card p-3">
                  <div className="min-w-0">
                    <p className="truncate font-semibold">{promotion.title}</p>
                    <p className="text-sm text-muted-foreground">
                      {promotion.kind === "discount"
                        ? t("merchant.discountLabel").replace("{percent}", String(promotion.discountPercent))
                        : t("merchant.freeDeliveryOffer")}
                    </p>
                  </div>
                  <span className="shrink-0 rounded-full bg-secondary px-2.5 py-1 text-xs font-medium">
                    {t(`admin.promoStatus.${promotion.approval}`)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {tab === "dashboard" && (
        <section className="flex flex-col gap-4">
          <div>
            <h2 className="text-xl font-bold">{t("merchant.salesTitle")}</h2>
            <p className="text-sm text-muted-foreground">{t("merchant.salesDescription")}</p>
          </div>
          {merchantView === "owner" && (
            <section className="flex flex-col gap-3 rounded-2xl border border-[#FBB44A]/60 bg-card p-4 shadow-sm">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3 className="font-bold">$OMNI · {language === "es" ? "Billetera del local" : "Store wallet"}</h3>
                  <p className="mt-1 whitespace-nowrap text-xl font-black tabular-nums sm:text-2xl">
                    {merchantOmniBalance} $OMNI
                  </p>
                </div>
                <Wallet className="size-5 text-[#593B8B]" aria-hidden="true" />
              </div>
              {storeFeaturedUntil && storeFeaturedUntil > Date.now() && (
                <p className="rounded-lg bg-primary/10 px-3 py-2 text-xs font-medium text-primary">
                  {language === "es"
                    ? `Local destacado hasta ${new Date(storeFeaturedUntil).toISOString().slice(0, 10)}`
                    : `Store featured until ${new Date(storeFeaturedUntil).toISOString().slice(0, 10)}`}
                </p>
              )}
              <div className="grid gap-2 sm:grid-cols-2">
                <Button
                  type="button"
                  variant="outline"
                  disabled={merchantOmniBalance < 20}
                  onClick={() => redeemMerchantReward(20, "commission_discount")}
                >
                  {language === "es"
                    ? "20 $OMNI · Bonificación de comisión"
                    : "20 $OMNI · Commission bonus"}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  disabled={merchantOmniBalance < 15}
                  onClick={() => redeemMerchantReward(15, "store_feature")}
                >
                  {language === "es"
                    ? "15 $OMNI · Destacar local en portada"
                    : "15 $OMNI · Feature store on home"}
                </Button>
              </div>
              <p className="text-[11px] text-muted-foreground">
                {language === "es"
                  ? "La bonificación reduce 1 punto porcentual en la próxima comisión; destacar dura 7 días."
                  : "The bonus reduces the next commission by 1 percentage point; featuring lasts 7 days."}
              </p>
              {omniRewardMessage && (
                <p role="status" className="text-xs text-muted-foreground">
                  {omniRewardMessage}
                </p>
              )}
            </section>
          )}
          <div className="grid grid-cols-2 gap-3">
            <Metric label={t("merchant.todayNet")} value={<Price amount={todayNet} className="text-base" />} Icon={CircleDollarSign} />
            <Metric label={t("merchant.totalNet")} value={<Price amount={totalNet} className="text-base" />} Icon={Wallet} />
            <Metric label={t("merchant.totalOrders")} value={inStoreOrders.length} Icon={Truck} />
            <Metric label={t("merchant.completedOrders")} value={deliveredOrders.length} Icon={Check} />
          </div>
          <section aria-labelledby="merchant-current-status" className="flex flex-col gap-3">
            <h3 id="merchant-current-status" className="text-base font-bold">
              {t("merchant.currentStatus")}
            </h3>
            <div className="grid grid-cols-3 gap-2">
              <Metric
                label={t("merchant.cancelledCount")}
                value={cancellationCount}
                Icon={PackageX}
              />
              <Metric
                label={t("merchant.delayedCount")}
                value={delayedOrderCount}
                Icon={AlarmClock}
              />
              <Metric label={t("merchant.rating")} value="—" Icon={Star} />
            </div>
            <p className="text-xs text-muted-foreground">{t("merchant.noRatings")}</p>
          </section>
          <section
            aria-labelledby="merchant-partner-level"
            className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-4 shadow-sm"
          >
            <div className="flex items-center justify-between gap-3">
              <h3 id="merchant-partner-level" className="flex items-center gap-2 font-bold">
                <Trophy className="size-4 text-primary" aria-hidden="true" />
                {t("merchant.partnerLevel")}
              </h3>
              <span className="rounded-full bg-secondary px-2.5 py-1 text-xs font-semibold">
                {t(`merchant.level.${partnerLevel}`)}
              </span>
            </div>
            <p className="text-sm text-muted-foreground">
              {t("merchant.levelProgress").replace("{count}", String(deliveredCount))}
            </p>
            <div
              role="progressbar"
              aria-label={t("merchant.partnerLevel")}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round(levelProgress)}
              className="h-2 overflow-hidden rounded-full bg-secondary"
            >
              <div
                className="h-full rounded-full bg-primary transition-[width]"
                style={{ width: `${levelProgress}%` }}
              />
            </div>
            <p className="text-xs text-muted-foreground">
              {nextLevelTarget === null
                ? t("merchant.maxLevel")
                : t("merchant.levelRemaining").replace(
                    "{count}",
                    String(nextLevelTarget - deliveredCount),
                  )}
            </p>
            <p className="text-[11px] text-muted-foreground">
              {t("merchant.levelThresholds")}
            </p>
          </section>
        </section>
      )}

      {tab === "store" && (
        <section className="flex flex-col gap-4">
          <div>
            <h2 className="text-xl font-bold">{t("merchant.storeTabTitle")}</h2>
            <p className="text-sm text-muted-foreground">{t("merchant.storeTabDescription")}</p>
          </div>
          <form onSubmit={saveStoreDetails} className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-4">
            <h3 className="font-bold">{t("merchant.storeDetails")}</h3>
            <label className="flex flex-col gap-1 text-sm font-medium">
              {t("merchant.storeName")}
              <input
                required
                maxLength={80}
                value={storeForm.name}
                onChange={(event) => setStoreForm((current) => ({ ...current, name: event.target.value }))}
                className="rounded-lg border border-border bg-background px-3 py-2"
              />
            </label>
            <label className="flex flex-col gap-1 text-sm font-medium">
              {t("merchant.storeDescription")}
              <input
                required
                maxLength={80}
                value={storeForm.tagline}
                onChange={(event) => setStoreForm((current) => ({ ...current, tagline: event.target.value }))}
                className="rounded-lg border border-border bg-background px-3 py-2"
              />
            </label>
            <label className="flex flex-col gap-1 text-sm font-medium">
              {t("merchant.estimatedTime")}
              <input
                required
                maxLength={80}
                value={storeForm.eta}
                onChange={(event) => setStoreForm((current) => ({ ...current, eta: event.target.value }))}
                className="rounded-lg border border-border bg-background px-3 py-2"
              />
            </label>
            <label className="flex flex-col gap-1 text-sm font-medium">
              {t("merchant.address")}
              <textarea
                required
                maxLength={160}
                rows={2}
                value={storeForm.address}
                onChange={(event) => setStoreForm((current) => ({ ...current, address: event.target.value }))}
                className="resize-y rounded-lg border border-border bg-background px-3 py-2"
              />
            </label>
            {storeFormError && <p role="alert" className="text-sm text-destructive">{t("merchant.invalidStoreDetails")}</p>}
            {storeSaved && !operationsStorageError && (
              <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
                <Check className="size-4" aria-hidden="true" />
                {t("merchant.storeSaved")}
              </p>
            )}
            <Button type="submit" disabled={!operationsReady}>
              <Save className="size-4" aria-hidden="true" />
              {t("merchant.saveStoreDetails")}
            </Button>
          </form>
          <section aria-labelledby="merchant-team" className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-4 shadow-sm">
            <div>
              <h3 id="merchant-team" className="flex items-center gap-2 font-bold">
                <Users className="size-4 text-primary" aria-hidden="true" />
                {t("merchant.teamTitle")}
              </h3>
              <p className="mt-1 text-sm text-muted-foreground">
                {t("merchant.teamDescription")}
              </p>
            </div>
            <form onSubmit={saveMerchantEmployeeAccount} className="flex flex-col gap-3">
              <label className="flex flex-col gap-1 text-sm font-medium">
                {t("merchant.piUsername")}
                <input
                  required
                  type="text"
                  autoComplete="off"
                  maxLength={31}
                  pattern="@?[A-Za-z0-9_]{3,30}"
                  value={employeeUsername}
                  onChange={(event) => {
                    setEmployeeUsername(event.target.value);
                    setEmployeeSaveResult(null);
                  }}
                  placeholder="@mostrador"
                  className="rounded-lg border border-border bg-background px-3 py-2"
                />
              </label>
              <p className="rounded-lg bg-secondary px-3 py-2 text-sm">
                {t("merchant.counterRole")}
              </p>
              {employeeSaveResult === "failed" && (
                <p role="alert" className="text-sm text-destructive">
                  {t("merchant.accountSaveError")}
                </p>
              )}
              {employeeSaveResult === "saved" && merchantEmployeeUsername && (
                <p role="status" className="text-sm text-muted-foreground">
                  {t("merchant.accountSaved").replace(
                    "{username}",
                    merchantEmployeeUsername,
                  )}
                </p>
              )}
              {subAccountError && (
                <p role="alert" className="text-sm text-destructive">
                  {t("merchant.accountSaveError")}
                </p>
              )}
              <Button type="submit" disabled={!subAccountsReady}>
                <Users className="size-4" aria-hidden="true" />
                {t("merchant.saveTeamAccount")}
              </Button>
            </form>
          </section>
        </section>
      )}

      <nav
        aria-label={t("merchant.navigation")}
        className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-card pb-[env(safe-area-inset-bottom)]"
      >
        <ul className={`mx-auto grid max-w-md gap-1 px-2 py-1.5 ${
          visibleTabs.length === 1 ? "grid-cols-1" : "grid-cols-5"
        }`}>
          {visibleTabs.map(({ id, labelKey, Icon }) => (
            <li key={id}>
              <button
                type="button"
                onClick={() => setTab(id)}
                aria-current={tab === id ? "page" : undefined}
                className={`flex min-h-14 w-full flex-col items-center justify-center gap-1 rounded-xl text-[10px] font-semibold ${
                  tab === id ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-secondary"
                }`}
              >
                <Icon className="size-5" aria-hidden="true" />
                <span className="leading-none">{t(labelKey)}</span>
              </button>
            </li>
          ))}
        </ul>
      </nav>
    </div>
  );
}
