"use client";

import React, { useEffect, useMemo, useState, type FormEvent } from "react";
import {
  Activity,
  ArrowLeft,
  BadgePercent,
  Bike,
  Building2,
  Check,
  CircleDollarSign,
  LifeBuoy,
  MessageSquare,
  Pause,
  Play,
  Search,
  ShieldCheck,
  Tag,
  UserPlus,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { OrderCard } from "@/components/omnidrop/order-card";
import { OrderSettlement } from "@/components/omnidrop/order-settlement";
import { DEMO_RIDERS, formatPi, STORES } from "@/lib/omnidrop/data";
import { useOmnidrop } from "@/lib/omnidrop/store";
import type { SupportTicket } from "@/lib/omnidrop/store";
import { calculateOrderFinancials } from "@/lib/omnidrop/financials";
import { usePlatformConfig } from "@/contexts/platform-config-context";
import { useRiderOperations } from "@/contexts/rider-operations-context";
import { useTranslation } from "@/lib/i18n";
import {
  useMerchantOperations,
  type MerchantPromotionApproval,
} from "@/contexts/merchant-operations-context";
import {
  type AdminPreviewMode,
  useSubAccounts,
} from "@/contexts/subaccount-context";

type SupportActor = {
  id: string;
  name: string;
  type: "Comercio" | "Repartidor";
  Icon: typeof Activity;
};

type AdminSection = "dashboard" | "finance" | "actors" | "audit" | "team";

function PromotionReview({
  promotions,
  getStoreDetails,
  setPromotionApproval,
  ready,
  t,
}: {
  promotions: ReturnType<typeof useMerchantOperations>["promotions"];
  getStoreDetails: ReturnType<typeof useMerchantOperations>["getStoreDetails"];
  setPromotionApproval: ReturnType<typeof useMerchantOperations>["setPromotionApproval"];
  ready: boolean;
  t: (key: string) => string;
}) {
  const [hasError, setHasError] = useState(false);

  function review(promotionId: string, approval: MerchantPromotionApproval) {
    try {
      setPromotionApproval(promotionId, approval);
      setHasError(false);
    } catch (error) {
      console.error("Could not review merchant promotion:", error);
      setHasError(true);
    }
  }

  return (
    <section aria-labelledby="admin-promotions" className="flex flex-col gap-3">
      <h3 id="admin-promotions" className="flex items-center gap-2 font-bold">
        <Tag className="size-4 text-primary" aria-hidden="true" />
        {t("admin.supportPromos")}
      </h3>
      {hasError && (
        <p role="alert" className="text-sm text-destructive">
          {t("admin.promoReviewError")}
        </p>
      )}
      {promotions.length === 0 ? (
        <p className="rounded-xl border border-dashed border-border p-4 text-center text-sm text-muted-foreground">
          {t("admin.noSupportPromos")}
        </p>
      ) : (
        <ul className="flex flex-col gap-2">
          {promotions.map((promotion) => (
            <li
              key={promotion.id}
              className="flex flex-col gap-3 rounded-xl border border-border bg-card p-3"
            >
              <div>
                <p className="font-semibold">{promotion.title}</p>
                <p className="text-xs text-muted-foreground">
                  {getStoreDetails(promotion.storeId)?.name ?? promotion.storeId}
                  {" · "}
                  {promotion.kind === "discount"
                    ? t("admin.promoDiscount").replace(
                        "{percent}",
                        String(promotion.discountPercent),
                      )
                    : t("merchant.freeDeliveryOffer")}
                </p>
                <p className="mt-1 text-xs font-medium text-primary">
                  {t(`admin.promoStatus.${promotion.approval}`)}
                </p>
              </div>
              {promotion.approval === "pending" && (
                <div className="grid grid-cols-2 gap-2">
                  <Button
                    type="button"
                    size="sm"
                    disabled={!ready}
                    onClick={() => review(promotion.id, "approved")}
                  >
                    <Check className="size-4" aria-hidden="true" />
                    {t("admin.approvePromo")}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={!ready}
                    onClick={() => review(promotion.id, "rejected")}
                  >
                    <X className="size-4" aria-hidden="true" />
                    {t("admin.rejectPromo")}
                  </Button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function SupportTicketAudit({
  tickets,
  resolveSupportTicket,
  getStoreDetails,
  language,
  t,
  ready,
}: {
  tickets: SupportTicket[];
  resolveSupportTicket: ReturnType<typeof useOmnidrop>["resolveSupportTicket"];
  getStoreDetails: ReturnType<typeof useMerchantOperations>["getStoreDetails"];
  language: "es" | "en";
  t: (key: string) => string;
  ready: boolean;
}) {
  const [error, setError] = useState<string | null>(null);

  function resolve(ticketId: string) {
    const result = resolveSupportTicket(ticketId);
    setError(
      result.ok
        ? null
        : language === "es"
          ? t("admin.ticketResolveError")
          : result.message ?? t("admin.ticketResolveError"),
    );
  }

  const sortedTickets = [...tickets].sort(
    (a, b) => b.createdAt - a.createdAt,
  );

  return (
    <section aria-labelledby="admin-support-ticket-audit" className="flex flex-col gap-3">
      <div>
        <h3 id="admin-support-ticket-audit" className="text-base font-bold">
          {t("admin.supportTicketsTitle")}
        </h3>
        <p className="text-xs text-muted-foreground">
          {t("admin.supportTicketsDescription")}
        </p>
      </div>
      {error && (
        <p role="alert" className="rounded-lg bg-destructive/10 p-2 text-sm text-destructive">
          {error}
        </p>
      )}
      {sortedTickets.length === 0 ? (
        <p className="rounded-xl border border-dashed border-border p-4 text-center text-sm text-muted-foreground">
          {t("admin.noSupportTickets")}
        </p>
      ) : (
        <ul className="flex flex-col gap-2">
          {sortedTickets.map((ticket) => (
            <li
              key={ticket.id}
              className="flex flex-col gap-2 rounded-xl border border-border bg-card p-3"
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wide text-primary">
                    {t(`admin.ticketSources.${ticket.source}`)}
                    {" · "}
                    {t(ticket.category)}
                  </p>
                  <p className="font-semibold">{t(ticket.issue)}</p>
                </div>
                <span
                  className={`rounded-full px-2 py-1 text-[10px] font-bold ${
                    ticket.resolvedAt === undefined
                      ? "bg-warning/20 text-warning-foreground"
                      : "bg-primary/10 text-primary"
                  }`}
                >
                  {t(
                    ticket.resolvedAt === undefined
                      ? "admin.ticketOpen"
                      : "admin.ticketResolved",
                  )}
                </span>
              </div>
              <p className="text-sm text-muted-foreground">{ticket.details}</p>
              {(ticket.storeId || ticket.orderId) && (
                <p className="text-xs text-muted-foreground">
                  {ticket.storeId &&
                    getStoreDetails(ticket.storeId)?.name}
                  {ticket.storeId && ticket.orderId ? " · " : ""}
                  {ticket.orderId &&
                    t("admin.incidentOrder").replace("{id}", ticket.orderId)}
                </p>
              )}
              <p className="text-xs text-muted-foreground">
                {new Date(ticket.createdAt).toLocaleString(
                  language === "es" ? "es-AR" : "en-US",
                )}
              </p>
              {ticket.resolvedAt === undefined ? (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={!ready}
                  onClick={() => resolve(ticket.id)}
                >
                  <Check className="size-4" aria-hidden="true" />
                  {t("admin.resolveTicket")}
                </Button>
              ) : (
                <p className="text-xs text-muted-foreground">
                  {t("admin.ticketResolvedAt").replace(
                    "{date}",
                    new Date(ticket.resolvedAt).toLocaleString(
                      language === "es" ? "es-AR" : "en-US",
                    ),
                  )}
                </p>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function OrderEventAudit({
  orders,
  getStoreDetails,
  language,
  t,
}: {
  orders: ReturnType<typeof useOmnidrop>["orders"];
  getStoreDetails: ReturnType<typeof useMerchantOperations>["getStoreDetails"];
  language: "es" | "en";
  t: (key: string) => string;
}) {
  const sortedOrders = [...orders].sort((a, b) => b.createdAt - a.createdAt);
  return (
    <section aria-labelledby="admin-order-event-audit" className="flex flex-col gap-3">
      <div>
        <h3 id="admin-order-event-audit" className="text-base font-bold">
          {t("admin.orderEventsTitle")}
        </h3>
        <p className="text-xs text-muted-foreground">
          {t("admin.orderEventsDescription")}
        </p>
      </div>
      {sortedOrders.length === 0 ? (
        <p className="rounded-xl border border-dashed border-border p-4 text-center text-sm text-muted-foreground">
          {t("admin.noOrders")}
        </p>
      ) : (
        <ul className="flex flex-col gap-2">
          {sortedOrders.map((order) => {
            const events = [...(order.events ?? [])].sort(
              (a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp),
            );
            return (
              <li key={order.id}>
                <details className="rounded-xl border border-border bg-card">
                  <summary className="cursor-pointer list-none p-3">
                    <span className="flex flex-wrap items-center justify-between gap-2">
                      <span>
                        <span className="block font-semibold">{order.id}</span>
                        <span className="text-xs text-muted-foreground">
                          {getStoreDetails(order.storeId)?.name ?? order.storeId}
                          {" · "}
                          {order.customer}
                        </span>
                      </span>
                      <span
                        className={`rounded-full px-2 py-1 text-[10px] font-bold ${
                          order.status === "cancelled"
                            ? "bg-destructive/10 text-destructive"
                            : "bg-secondary text-secondary-foreground"
                        }`}
                      >
                        {t(`status.${order.status}`)}
                      </span>
                    </span>
                  </summary>
                  {events.length === 0 ? (
                    <p className="border-t border-border p-3 text-xs text-muted-foreground">
                      {t("admin.noOrderEvents")}
                    </p>
                  ) : (
                    <ol className="flex flex-col gap-2 border-t border-border p-3">
                      {events.map((event, index) => (
                        <li
                          key={`${event.timestamp}-${event.status}-${index}`}
                          className="border-l-2 border-[#593B8B]/30 pl-3"
                        >
                          <p className="text-sm font-semibold">
                            {t(`admin.orderEvents.${event.status}`)}
                          </p>
                          <p className="text-xs text-muted-foreground">
                            {event.actor}
                            {" · "}
                            {new Date(event.timestamp).toLocaleString(
                              language === "es" ? "es-AR" : "en-US",
                            )}
                          </p>
                          {event.note && (
                            <p className="mt-1 text-xs text-muted-foreground">
                              {event.note}
                            </p>
                          )}
                        </li>
                      ))}
                    </ol>
                  )}
                </details>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

function AdminViewSwitcher({
  mode,
  supportUsername,
  onChange,
  t,
}: {
  mode: AdminPreviewMode;
  supportUsername: string | null;
  onChange: (mode: AdminPreviewMode) => void;
  t: (key: string) => string;
}) {
  return (
    <div
      role="group"
      aria-label={t("admin.previewView")}
      className="grid grid-cols-2 gap-2"
    >
      <Button
        type="button"
        size="sm"
        variant={mode === "owner" ? "default" : "outline"}
        onClick={() => onChange("owner")}
      >
        <ShieldCheck className="size-4" aria-hidden="true" />
        {t("admin.ownerView")}
      </Button>
      <Button
        type="button"
        size="sm"
        variant={mode === "support" ? "default" : "outline"}
        onClick={() => onChange("support")}
      >
        <LifeBuoy className="size-4" aria-hidden="true" />
        {supportUsername
          ? `${t("admin.supportView")} (${supportUsername})`
          : t("admin.supportView")}
      </Button>
    </div>
  );
}

function SupportPreview({
  incidents,
  promotions,
  getStoreDetails,
  language,
  t,
  supportUsername,
  orders,
  supportTickets,
  resolveSupportTicket,
  supportTicketsReady,
  setPromotionApproval,
  promotionsReady,
}: {
  incidents: ReturnType<typeof useRiderOperations>["incidents"];
  promotions: ReturnType<typeof useMerchantOperations>["promotions"];
  getStoreDetails: ReturnType<typeof useMerchantOperations>["getStoreDetails"];
  language: "es" | "en";
  t: (key: string) => string;
  supportUsername: string | null;
  orders: ReturnType<typeof useOmnidrop>["orders"];
  supportTickets: SupportTicket[];
  resolveSupportTicket: ReturnType<typeof useOmnidrop>["resolveSupportTicket"];
  supportTicketsReady: boolean;
  setPromotionApproval: ReturnType<typeof useMerchantOperations>["setPromotionApproval"];
  promotionsReady: boolean;
}) {
  return (
    <div className="flex flex-col gap-5">
      <header className="rounded-2xl border border-border bg-card p-4">
        <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-primary">
          <LifeBuoy className="size-4" aria-hidden="true" />
          {t("admin.supportView")}
        </p>
        <h2 className="mt-1 text-xl font-bold">{t("admin.supportTitle")}</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          {t("admin.supportDescription")}
        </p>
        {supportUsername && (
          <p className="mt-2 text-xs text-muted-foreground">{supportUsername}</p>
        )}
      </header>

      <section aria-labelledby="admin-support-disputes" className="flex flex-col gap-3">
        <h3 id="admin-support-disputes" className="flex items-center gap-2 font-bold">
          <MessageSquare className="size-4 text-primary" aria-hidden="true" />
          {t("admin.supportDisputes")}
        </h3>
        {incidents.length === 0 ? (
          <p className="rounded-xl border border-dashed border-border p-4 text-center text-sm text-muted-foreground">
            {t("admin.noRiderIncidents")}
          </p>
        ) : (
          <ul className="flex flex-col gap-2">
            {incidents.map((incident) => (
              <li key={incident.id} className="rounded-xl border border-border bg-card p-3 text-sm">
                <p className="font-semibold">
                  {incident.type === "merchant_help"
                    ? t("admin.merchantHelp")
                    : t(`rider.incident${incident.type === "store_problem" ? "StoreProblem" : incident.type === "safety" ? "Safety" : "Cancellation"}`)}
                </p>
                {(incident.orderId || incident.storeId) && (
                  <p className="text-xs text-muted-foreground">
                    {incident.storeId &&
                      t("admin.incidentStore").replace(
                        "{store}",
                        getStoreDetails(incident.storeId)?.name ?? incident.storeId,
                      )}
                    {incident.storeId && incident.orderId ? " · " : ""}
                    {incident.orderId &&
                      t("admin.incidentOrder").replace("{id}", incident.orderId)}
                  </p>
                )}
                <p className="mt-1 text-xs text-muted-foreground">
                  {new Date(incident.createdAt).toLocaleString(
                    language === "es" ? "es-AR" : "en-US",
                  )}
                </p>
              </li>
            ))}
          </ul>
        )}
      </section>

      <SupportTicketAudit
        tickets={supportTickets}
        resolveSupportTicket={resolveSupportTicket}
        getStoreDetails={getStoreDetails}
        language={language}
        t={t}
        ready={supportTicketsReady}
      />

      <OrderEventAudit
        orders={orders}
        getStoreDetails={getStoreDetails}
        language={language}
        t={t}
      />

      <PromotionReview
        promotions={promotions}
        getStoreDetails={getStoreDetails}
        setPromotionApproval={setPromotionApproval}
        ready={promotionsReady}
        t={t}
      />

      <section aria-labelledby="admin-support-order-audit" className="flex flex-col gap-3">
        <h3 id="admin-support-order-audit" className="font-bold">
          {t("admin.supportOrderAudit")}
        </h3>
        {orders.length === 0 ? (
          <p className="rounded-xl border border-dashed border-border p-4 text-center text-sm text-muted-foreground">
            {t("admin.noOrders")}
          </p>
        ) : (
          <ul className="flex flex-col gap-2">
            {orders.map((order) => (
              <li key={order.id} className="rounded-xl border border-border bg-card p-3">
                <p className="font-semibold">{order.id}</p>
                <p className="text-xs text-muted-foreground">
                  {getStoreDetails(order.storeId)?.name ?? order.storeId}
                  {" · "}
                  {t(`status.${order.status}`)}
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  {new Date(order.createdAt).toLocaleString(
                    language === "es" ? "es-AR" : "en-US",
                  )}
                </p>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function MetricCard({
  label,
  value,
  referenceValue,
  Icon,
}: {
  label: string;
  value: number;
  referenceValue: number;
  Icon: typeof Activity;
}) {
  return (
    <article className="rounded-2xl border border-border bg-card p-4 shadow-sm">
      <div className="flex items-center justify-between gap-2">
        <p className="min-w-0 text-xs font-medium text-muted-foreground">{label}</p>
        <Icon className="size-4 shrink-0 text-primary" aria-hidden="true" />
      </div>
      <p className="mt-2 whitespace-nowrap text-base font-bold tabular-nums sm:text-xl">
        π {formatPi(value)}
      </p>
      <p className="mt-1 whitespace-nowrap text-xs tabular-nums text-muted-foreground">
        Ref. {formatPi(referenceValue)}
      </p>
    </article>
  );
}

export function ControlTowerView() {
  const {
    orders,
    supportTickets,
    resolveSupportTicket,
    ready: omnidropReady,
  } = useOmnidrop();
  const {
    products,
    promotions,
    getStoreDetails,
    ready: merchantOperationsReady,
    setPromotionApproval,
  } = useMerchantOperations();
  const { incidents, riderProfiles } = useRiderOperations();
  const { language, t } = useTranslation();
  const {
    adminSupportUsername,
    ready: subAccountsReady,
    error: subAccountError,
    saveAdminSupport,
    adminPreviewMode,
    setAdminPreviewMode,
    previewAccess,
    setPreviewAccess,
  } = useSubAccounts();
  const {
    config,
    ready,
    storageError,
    updateConfig,
    isActorActive,
    setActorActive,
  } = usePlatformConfig();
  const [query, setQuery] = useState("");
  const [activeSection, setActiveSection] = useState<AdminSection>("dashboard");
  const [supportUsernameInput, setSupportUsernameInput] = useState("");
  const [supportAccountSaved, setSupportAccountSaved] = useState<
    "saved" | "failed" | null
  >(null);

  useEffect(() => {
    if (subAccountsReady) {
      setSupportUsernameInput(adminSupportUsername ?? "");
    }
  }, [adminSupportUsername, subAccountsReady]);

  useEffect(() => {
    setActiveSection("dashboard");
  }, [adminPreviewMode]);

  // Financial totals count delivered orders only: cancelled or in-progress
  // orders must not inflate GMV, commissions or settlements.
  const totals = useMemo(
    () =>
      orders.reduce(
        (sum, order) => {
          if (order.status !== "delivered") return sum;
          const row = calculateOrderFinancials(order, config, products);
          sum.gmv += row.productSubtotal;
          sum.commission += row.platformCommissionPi;
          sum.merchants += row.merchantNetPi;
          const performanceBonus = order.riderPerformanceBonusPi ?? 0;
          sum.riders += row.riderFeePi + performanceBonus;
          sum.riderBonuses += performanceBonus;
          return sum;
        },
        { gmv: 0, commission: 0, merchants: 0, riders: 0, riderBonuses: 0 },
      ),
    [orders, config, products],
  );
  const todayTotals = useMemo(() => {
    const now = new Date();
    const todayStart = new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate(),
    ).getTime();
    const tomorrowStart = todayStart + 24 * 60 * 60 * 1000;
    return orders.reduce(
      (sum, order) => {
        if (
          order.status !== "delivered" ||
          order.createdAt < todayStart ||
          order.createdAt >= tomorrowStart
        ) {
          return sum;
        }
        const row = calculateOrderFinancials(order, config, products);
        sum.gmv += row.productSubtotal;
        sum.commission += row.platformCommissionPi;
        return sum;
      },
      { gmv: 0, commission: 0 },
    );
  }, [orders, config, products]);
  const isSupport = adminPreviewMode === "support";
  /** Commissions and Team (support account setup) are for the Owner only. */
  const isOwnerOnlySection = (id: AdminSection) =>
    id === "finance" || id === "team";
  const canSeeSection = (id: AdminSection) =>
    !isSupport || !isOwnerOnlySection(id);
  const canSwitchAdminView =
    previewAccess?.module !== "admin" ||
    previewAccess.accessLevel !== "support";
  const sectionCards: {
    id: Exclude<AdminSection, "dashboard">;
    titleKey: string;
    descriptionKey: string;
    Icon: typeof Activity;
  }[] = [
    {
      id: "finance",
      titleKey: "admin.sectionFinance",
      descriptionKey: "admin.sectionFinanceDescription",
      Icon: CircleDollarSign,
    },
    {
      id: "actors",
      titleKey: "admin.sectionActors",
      descriptionKey: "admin.sectionActorsDescription",
      Icon: Building2,
    },
    {
      id: "audit",
      titleKey: "admin.sectionAudit",
      descriptionKey: "admin.sectionAuditDescription",
      Icon: Search,
    },
    {
      id: "team",
      titleKey: "admin.sectionTeam",
      descriptionKey: "admin.sectionTeamDescription",
      Icon: UserPlus,
    },
  ];
  const sectionTitleKey =
    sectionCards.find(({ id }) => id === activeSection)?.titleKey ??
    "admin.dashboardTitle";

  const filteredOrders = orders.filter((order) => {
    const storeName = getStoreDetails(order.storeId)?.name ?? "";
    const haystack = `${order.id} ${order.customer} ${storeName} ${order.status}`;
    return haystack.toLowerCase().includes(query.trim().toLowerCase());
  });

  function updateNumber(
    field:
      | "platformCommissionPercent"
      | "riderBaseFeePi"
      | "riderBonusPerKmPi"
      | "piExchangeRate",
    rawValue: string,
  ) {
    if (rawValue.trim() === "") return;
    const value = Number(rawValue);
    if (Number.isFinite(value)) updateConfig({ [field]: value });
  }

  const actors: SupportActor[] = [
    ...STORES.flatMap((baseStore) => {
      const store = getStoreDetails(baseStore.id);
      return store ? [{
        id: store.id,
        name: store.name,
        type: "Comercio" as const,
        Icon: Building2,
      }] : [];
    }),
    ...DEMO_RIDERS.map((rider) => ({
      id: rider.id,
      name: rider.name,
      type: "Repartidor" as const,
      Icon: Bike,
    })),
  ];

  function saveSupportAccount(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const saved = saveAdminSupport(supportUsernameInput);
    setSupportAccountSaved(saved ? "saved" : "failed");
    if (saved && !supportUsernameInput.trim().startsWith("@")) {
      setSupportUsernameInput(`@${supportUsernameInput.trim()}`);
    }
  }

  return (
    // pb-24 keeps the fixed bottom navigation from covering the last content.
    <div className="mx-auto flex w-full max-w-md flex-col gap-5 pb-24">
      {activeSection === "dashboard" ? (
        <>
          <header className="flex items-start justify-between gap-3">
            <div>
              <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-primary">
                <ShieldCheck className="size-4" aria-hidden="true" />
                Torre de Control
              </p>
              <h2 className="mt-1 text-2xl font-bold">{t("admin.dashboardTitle")}</h2>
              <p className="mt-1 text-sm text-muted-foreground">
                {t("admin.dashboardDescription")}
              </p>
              {previewAccess?.module === "admin" && (
                <p className="mt-2 text-xs text-muted-foreground">
                  {previewAccess.username}
                </p>
              )}
            </div>
            <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-secondary px-2.5 py-1 text-xs font-medium">
              <Activity className="size-3.5 text-primary" aria-hidden="true" />
              Vista previa
            </span>
          </header>

          {canSwitchAdminView && (
            <AdminViewSwitcher
              mode={adminPreviewMode}
              supportUsername={adminSupportUsername}
              onChange={setAdminPreviewMode}
              t={t}
            />
          )}

          {previewAccess?.module === "admin" && (
            <Button
              type="button"
              variant="outline"
              className="w-fit"
              onClick={() => setPreviewAccess(null)}
            >
              {t("previewAccess.changeAccount")}
            </Button>
          )}

          {!isSupport && (
            <div className="grid grid-cols-2 gap-3">
              <MetricCard
                label={t("admin.gmvToday")}
                value={todayTotals.gmv}
                referenceValue={todayTotals.gmv * config.piExchangeRate}
                Icon={CircleDollarSign}
              />
              <MetricCard
                label={t("admin.netCommissionToday")}
                value={todayTotals.commission}
                referenceValue={todayTotals.commission * config.piExchangeRate}
                Icon={BadgePercent}
              />
            </div>
          )}

          <nav aria-label={t("admin.dashboardTitle")} className="grid grid-cols-2 gap-3">
            {sectionCards
              .filter(({ id }) => canSeeSection(id))
              .map(({ id, titleKey, descriptionKey, Icon }) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setActiveSection(id)}
                  className="flex min-h-36 flex-col items-start rounded-2xl border border-border bg-card p-4 text-left shadow-sm transition-colors hover:bg-secondary focus-visible:outline-2 focus-visible:outline-ring"
                >
                  <Icon className="size-5 text-primary" aria-hidden="true" />
                  <span className="mt-3 font-bold">{t(titleKey)}</span>
                  <span className="mt-1 text-xs text-muted-foreground">
                    {t(descriptionKey)}
                  </span>
                </button>
              ))}
          </nav>
        </>
      ) : (
        <>
          <Button
            type="button"
            variant="outline"
            className="w-fit"
            onClick={() => setActiveSection("dashboard")}
          >
            <ArrowLeft className="size-4" aria-hidden="true" />
            {t("admin.backToDashboard")}
          </Button>
          <header>
            <p className="text-xs font-semibold uppercase tracking-wide text-primary">
              Torre de Control
            </p>
            <h2 className="mt-1 text-xl font-bold">{t(sectionTitleKey)}</h2>
          </header>

      {activeSection === "team" && !isSupport && (
      <section
        aria-labelledby="admin-team"
        className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-4 shadow-sm"
      >
        <div>
          <h3 id="admin-team" className="flex items-center gap-2 font-bold">
            <UserPlus className="size-4 text-primary" aria-hidden="true" />
            {t("admin.teamTitle")}
          </h3>
          <p className="mt-1 text-sm text-muted-foreground">
            {t("admin.teamDescription")}
          </p>
        </div>
        <form onSubmit={saveSupportAccount} className="flex flex-col gap-3">
          <label className="flex flex-col gap-1 text-sm font-medium">
            {t("admin.piUsername")}
            <input
              required
              type="text"
              autoComplete="off"
              maxLength={31}
              pattern="@?[A-Za-z0-9_]{3,30}"
              value={supportUsernameInput}
              onChange={(event) => {
                setSupportUsernameInput(event.target.value);
                setSupportAccountSaved(null);
              }}
              placeholder="@soporte"
              className="rounded-lg border border-border bg-background px-3 py-2"
            />
          </label>
          <p className="rounded-lg bg-secondary px-3 py-2 text-sm">
            {t("admin.supportRole")}
          </p>
          {supportAccountSaved === "failed" && (
            <p role="alert" className="text-sm text-destructive">
              {t("admin.accountSaveError")}
            </p>
          )}
          {supportAccountSaved === "saved" && adminSupportUsername && (
            <p role="status" className="text-sm text-muted-foreground">
              {t("admin.accountSaved").replace("{username}", adminSupportUsername)}
            </p>
          )}
          {subAccountError && (
            <p role="alert" className="text-sm text-destructive">
              {t("admin.accountSaveError")}
            </p>
          )}
          <Button type="submit" disabled={!subAccountsReady}>
            <UserPlus className="size-4" aria-hidden="true" />
            {t("admin.saveTeamAccount")}
          </Button>
        </form>
      </section>
      )}

      {activeSection === "finance" && !isSupport && (
        <>
      {storageError && (
        <p role="alert" className="rounded-xl border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">
          {storageError}
        </p>
      )}

      <section aria-labelledby="admin-income" className="flex flex-col gap-3">
        <div>
          <h3 id="admin-income" className="text-base font-bold">
            Ingresos en tiempo real
          </h3>
          <p className="text-xs text-muted-foreground">
            Actualizado al cambiar pedidos o parámetros de plataforma.
          </p>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <MetricCard
            label="GMV (productos)"
            value={totals.gmv}
            referenceValue={totals.gmv * config.piExchangeRate}
            Icon={CircleDollarSign}
          />
          <MetricCard
            label="Comisiones netas OmniDrop"
            value={totals.commission}
            referenceValue={totals.commission * config.piExchangeRate}
            Icon={BadgePercent}
          />
          <MetricCard
            label="Total a comercios"
            value={totals.merchants}
            referenceValue={totals.merchants * config.piExchangeRate}
            Icon={Building2}
          />
          <MetricCard
            label="Total a repartidores (incluye bonos)"
            value={totals.riders}
            referenceValue={totals.riders * config.piExchangeRate}
            Icon={Bike}
          />
          <MetricCard
            label={t("admin.riderPerformanceBonuses")}
            value={totals.riderBonuses}
            referenceValue={totals.riderBonuses * config.piExchangeRate}
            Icon={Activity}
          />
        </div>
        <p className="text-right text-xs text-muted-foreground">
          Tasa Pi: 1 Pi = {formatPi(config.piExchangeRate)} unidades de referencia
        </p>
      </section>

      <section aria-labelledby="admin-config" className="rounded-2xl border border-border bg-card p-4 shadow-sm">
        <div className="mb-4">
          <h3 id="admin-config" className="text-base font-bold">
            Motor dinámico de comisiones
          </h3>
          <p className="text-xs text-muted-foreground">
            Los cambios se guardan en este navegador y recalculan los importes al instante.
          </p>
        </div>
        <div className="flex flex-col gap-5">
          <label className="flex flex-col gap-2">
            <span className="flex items-center justify-between text-sm font-medium">
              <span>Comisión Plataforma OmniDrop</span>
              <span className="tabular-nums">{config.platformCommissionPercent}%</span>
            </span>
            <input
              type="range"
              min="0"
              max="100"
              step="0.5"
              value={config.platformCommissionPercent}
              disabled={!ready}
              onChange={(event) =>
                updateNumber("platformCommissionPercent", event.target.value)
              }
              className="w-full accent-primary"
              aria-label="Comisión Plataforma OmniDrop"
            />
          </label>

          <label className="flex items-center justify-between gap-3 text-sm font-medium">
            <span>Tarifa Base del Repartidor (Pi)</span>
            <input
              type="number"
              min="0"
              step="0.1"
              value={config.riderBaseFeePi}
              disabled={!ready}
              onChange={(event) => updateNumber("riderBaseFeePi", event.target.value)}
              className="w-24 rounded-lg border border-border bg-background px-2 py-1.5 text-right tabular-nums"
            />
          </label>

          <label className="flex items-center justify-between gap-3 text-sm font-medium">
            <span>Bono por Km (Pi)</span>
            <input
              type="number"
              min="0"
              step="0.1"
              value={config.riderBonusPerKmPi}
              disabled={!ready}
              onChange={(event) => updateNumber("riderBonusPerKmPi", event.target.value)}
              className="w-24 rounded-lg border border-border bg-background px-2 py-1.5 text-right tabular-nums"
            />
          </label>

          <label className="flex items-center justify-between gap-3 text-sm font-medium">
            <span>Tasa de cambio Pi (unidades de referencia)</span>
            <input
              type="number"
              min="0.000001"
              step="0.01"
              value={config.piExchangeRate}
              disabled={!ready}
              onChange={(event) => updateNumber("piExchangeRate", event.target.value)}
              className="w-24 rounded-lg border border-border bg-background px-2 py-1.5 text-right tabular-nums"
            />
          </label>
        </div>
      </section>
        </>
      )}

      {activeSection === "actors" && (
        <>
      {storageError && (
        <p role="alert" className="rounded-xl border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">
          {storageError}
        </p>
      )}
      <section aria-labelledby="admin-actors" className="flex flex-col gap-3">
        <div>
          <h3 id="admin-actors" className="text-base font-bold">
            Gestión de comercios y repartidores
          </h3>
          <p className="text-xs text-muted-foreground">
            Pausar un comercio impide nuevos pedidos; pausar todos los repartidores impide reclamar entregas.
          </p>
        </div>
        <ul className="flex flex-col gap-2">
          {actors.map(({ id, name, type, Icon }) => {
            const active = isActorActive(id);
            const riderProfile = riderProfiles[id];
            const riderVerified = Boolean(
              riderProfile &&
                riderProfile.agreementAcceptedAt !== null &&
                riderProfile.insurancePolicyNumber.trim(),
            );
            return (
              <li
                key={id}
                className="flex items-center gap-3 rounded-xl border border-border bg-card p-3"
              >
                <Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-semibold">{name}</span>
                  <span className="text-xs text-muted-foreground">{type}</span>
                  {type === "Repartidor" && (
                    <span className="mt-1 block text-xs text-muted-foreground">
                      {riderProfile && (
                        <>
                          {t("admin.riderVehicle")}:{" "}
                          {t(`rider.vehicles.${riderProfile.vehicle}`)}
                          {" · "}
                        </>
                      )}
                      {t(
                        riderVerified
                          ? "admin.riderAgreementVerified"
                          : "admin.riderAgreementPending",
                      )}
                    </span>
                  )}
                </span>
                <span className={active ? "text-xs text-primary" : "text-xs text-muted-foreground"}>
                  {active ? "Activo" : "Pausado"}
                </span>
                <Button
                  type="button"
                  variant={active ? "outline" : "default"}
                  size="sm"
                  disabled={!ready}
                  onClick={() => setActorActive(id, !active)}
                  aria-label={`${active ? "Pausar" : "Activar"} ${name}`}
                >
                  {active ? (
                    <Pause className="size-4" aria-hidden="true" />
                  ) : (
                    <Play className="size-4" aria-hidden="true" />
                  )}
                  <span className="sr-only">{active ? "Pausar" : "Activar"}</span>
                </Button>
              </li>
            );
          })}
        </ul>
      </section>
        </>
      )}

      {activeSection === "audit" && (
        isSupport ? (
          <SupportPreview
            incidents={incidents}
            promotions={promotions}
            getStoreDetails={getStoreDetails}
            language={language}
            t={t}
            supportUsername={previewAccess?.username ?? adminSupportUsername}
            orders={orders}
            supportTickets={supportTickets}
            resolveSupportTicket={resolveSupportTicket}
            supportTicketsReady={omnidropReady}
            setPromotionApproval={setPromotionApproval}
            promotionsReady={merchantOperationsReady}
          />
        ) : (
          <>
      <section aria-labelledby="admin-rider-audit" className="flex flex-col gap-3">
        <div>
          <h3 id="admin-rider-audit" className="text-base font-bold">
            {t("admin.riderAuditTitle")}
          </h3>
          <p className="text-xs text-muted-foreground">
            {t("admin.riderAuditDescription")}
          </p>
        </div>
        {incidents.length === 0 ? (
          <p className="rounded-xl border border-dashed border-border p-4 text-center text-sm text-muted-foreground">
            {t("admin.noRiderIncidents")}
          </p>
        ) : (
          <ul className="flex flex-col gap-2">
            {incidents.map((incident) => (
              <li
                key={incident.id}
                className="rounded-xl border border-border bg-card p-3 text-sm"
              >
                <p className="font-semibold">
                  {incident.type === "merchant_help"
                    ? t("admin.merchantHelp")
                    : t(`rider.incident${incident.type === "store_problem" ? "StoreProblem" : incident.type === "safety" ? "Safety" : "Cancellation"}`)}
                </p>
                {incident.storeId && (
                  <p className="text-xs text-muted-foreground">
                    {t("admin.incidentStore").replace(
                      "{store}",
                      getStoreDetails(incident.storeId)?.name ?? incident.storeId,
                    )}
                  </p>
                )}
                <p className="text-xs text-muted-foreground">
                  {incident.orderId
                    ? t("admin.incidentOrder").replace("{id}", incident.orderId)
                    : t("rider.noIncidentOrder")}
                  {" · "}
                  {new Date(incident.createdAt).toLocaleString(
                    language === "es" ? "es-AR" : "en-US",
                  )}
                </p>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="admin-audit" className="flex flex-col gap-3">
        <div>
          <h3 id="admin-audit" className="text-base font-bold">
            Auditoría de pedidos
          </h3>
          <p className="text-xs text-muted-foreground">
            Desglose de producto, comisión, pago a comercio y tarifa de reparto.
          </p>
        </div>
        <label className="relative block">
          <Search
            className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
            aria-hidden="true"
          />
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Buscar ID, cliente, comercio o estado"
            className="w-full rounded-xl border border-border bg-card py-2.5 pl-9 pr-3 text-sm"
          />
        </label>
        {filteredOrders.length === 0 ? (
          <p className="rounded-xl border border-dashed border-border p-4 text-center text-sm text-muted-foreground">
            No se encontraron pedidos.
          </p>
        ) : (
          <ul className="flex flex-col gap-3">
            {filteredOrders.map((order) => (
              <li key={order.id}>
                <OrderCard
                  order={order}
                  footer={<OrderSettlement order={order} role="admin" />}
                />
              </li>
            ))}
          </ul>
        )}
      </section>

          <SupportTicketAudit
            tickets={supportTickets}
            resolveSupportTicket={resolveSupportTicket}
            getStoreDetails={getStoreDetails}
            language={language}
            t={t}
            ready={omnidropReady}
          />

          <OrderEventAudit
            orders={orders}
            getStoreDetails={getStoreDetails}
            language={language}
            t={t}
          />
          <PromotionReview
            promotions={promotions}
            getStoreDetails={getStoreDetails}
            setPromotionApproval={setPromotionApproval}
            ready={merchantOperationsReady}
            t={t}
          />
          </>
        )
      )}
        </>
      )}

      {/* Nueva barra de navegación inferior */}
      <nav
        aria-label="Admin Navigation"
        className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-card pb-[env(safe-area-inset-bottom)]"
      >
        <ul
          className={`mx-auto grid gap-1 px-2 py-1.5 max-w-md ${
            isSupport ? "grid-cols-3" : "grid-cols-5"
          }`}
        >
          {(
            [
              { id: "dashboard", label: "Tablero", Icon: Activity },
              { id: "finance", label: "Comisiones", Icon: CircleDollarSign },
              { id: "actors", label: "Actores", Icon: Building2 },
              { id: "audit", label: "Auditoría", Icon: Search },
              { id: "team", label: "Equipo", Icon: UserPlus },
            ] satisfies { id: AdminSection; label: string; Icon: typeof Activity }[]
          )
            // Support sees neither Commissions nor Team, same as the dashboard cards.
            .filter(({ id }) => canSeeSection(id))
            .map(({ id, label, Icon }) => (
            <li key={id}>
              <button
                type="button"
                aria-current={activeSection === id ? "page" : undefined}
                onClick={() => setActiveSection(id)}
                className={`flex min-h-14 w-full flex-col items-center justify-center gap-1 rounded-xl text-[10px] font-semibold ${
                  activeSection === id ? "bg-[#593B8B] text-white" : "text-muted-foreground hover:bg-[#F3EFF8]"
                }`}
              >
                <Icon className="size-5" aria-hidden="true" />
                <span className="leading-none">{label}</span>
              </button>
            </li>
          ))}
        </ul>
      </nav>
    </div>
  );
}

