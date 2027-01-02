"use client";

import { useTranslation } from "@/lib/i18n";

import { useEffect, useState } from "react";
import { useOmniNavigation, useScreen } from "@/contexts/omnidrop-navigation-context";
import { OmniBackButton } from "@/components/omnidrop/omni-back-button";
import {
  AlertTriangle,
  Bike,
  ChevronRight,
  Coins,
  KeyRound,
  LifeBuoy,
  ShieldAlert,
  Store,
  Ticket,
  TrendingUp,
  UserX,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { ReportProblem, useSupportReports } from "@/components/omnidrop/report-problem";
import { SupportTicketList } from "@/components/omnidrop/support-ticket-list";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import {
  AUTO_PAUSE_REJECTION_LIMIT,
  useRiderOperations,
  type RiderVehicle,
} from "@/contexts/rider-operations-context";
import { RIDER_ZONES, type Order, type RiderZoneId } from "@/lib/omnidrop/data";
import { ACTIVE_CITY } from "@/lib/omnidrop/cities";
import { savedNote } from "@/lib/omnidrop/saved-notes";
import {
  getSupportTicketStatus,
  useOmnidrop,
  type CreateSupportTicketInput,
} from "@/lib/omnidrop/store";

type HelpView = "home" | "tickets" | "safety" | "payments" | "profile" | "performance";
const HELP_PAGES: readonly Exclude<HelpView, "home">[] = [
  "tickets",
  "safety",
  "payments",
  "profile",
  "performance",
];
type QuickAction = "store" | "emergency" | "customer" | "pin";

/** Pause used when the rider reports a breakdown or street emergency. */
const SAFETY_PAUSE_MINUTES = 30;

/**
 * Rider Help Center: quick one-tap resolutions for the active order and
 * general categories for a Pi-only operation (no cash, no banks). Every
 * request becomes a real ticket in /admin; "Mis Tickets" shows its status and
 * the Support answer.
 */
export function RiderHelpSheet({
  open,
  onOpenChange,
  riderId,
  activeOrder,
  isPaused,
  storeWait,
  soundOn,
  demoMode,
  onConfirmArrival,
  onSimulateWait,
  onReleaseStoreDelay,
  onOpenReassignment,
  onNotice,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  riderId: string;
  /** Order the rider is working on, if any. */
  activeOrder: Order | null;
  isPaused: boolean;
  /** Store-delay rule: arrive, wait 4 minutes, then release without penalty. */
  storeWait: { arrived: boolean; remainingLabel: string; canRelease: boolean };
  soundOn: boolean;
  demoMode: boolean;
  onConfirmArrival: () => void;
  onSimulateWait: () => void;
  /** Releases the order without penalty (store delay); returns the notice. */
  onReleaseStoreDelay: () => string;
  /** Opens the previous reassignment flow (own problem, with penalty). */
  onOpenReassignment: () => void;
  onNotice: (text: string) => void;
}) {
  const { t } = useTranslation();
  const { createSupportTicket, supportTickets } = useOmnidrop();
  const { isOnline, pauseShift, reportIncident, riderMetrics, riderProfiles } =
    useRiderOperations();
  // NAV-2: each category opens over the Help Center home ("help/tickets").
  const nav = useOmniNavigation();
  const { screen } = useScreen("help");
  const view: HelpView = HELP_PAGES.find((page) => screen === `help/${page}`) ?? "home";
  const [details, setDetails] = useState("");
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);
  // A message belongs to the page it was shown on (Back clears it, as before).
  useEffect(() => setResult(null), [view]);
  const [sentQuick, setSentQuick] = useState<Record<string, string>>({});
  const [openQuick, setOpenQuick] = useState<QuickAction | null>(null);
  const [vehicle, setVehicle] = useState<RiderVehicle>(
    riderProfiles[riderId]?.vehicle ?? "bike",
  );
  const [zone, setZone] = useState<RiderZoneId>(RIDER_ZONES[0].id);

  const { reports, send: sendReport } = useSupportReports({ enabled: open && !demoMode });
  const myTickets = [...supportTickets, ...reports]
    .filter(
      (ticket) =>
        ticket.source === "rider" &&
        (ticket.riderId === riderId || ticket.riderId === undefined || ticket.phone !== undefined),
    )
    .sort((a, b) => b.createdAt - a.createdAt);
  const pendingCount = myTickets.filter(
    (ticket) => getSupportTicketStatus(ticket) !== "resolved",
  ).length;
  const autoPauseReviews = riderMetrics[riderId]?.accountReviews ?? [];

  /** Category, issue and fixed details are keys of the texts; without details, what the rider wrote. */
  function send(
    input: Omit<CreateSupportTicketInput, "source" | "riderId" | "details"> & {
      details?: string;
    },
  ): string | null {
    const response = createSupportTicket({
      ...input,
      source: "rider",
      riderId,
      details: input.details ?? (details.trim() || input.issue),
    });
    if (!response.ok || !response.ticketId) {
      setResult({
        ok: false,
        text: t("ui.riderHelpSheet.couldNotSendTheTicketTryAgain"),
      });
      return null;
    }
    setDetails("");
    const text = t("ui.riderHelpSheet.ticketValue1SentToSupportFollowIt", { value1: response.ticketId });
    setResult({ ok: true, text });
    return response.ticketId;
  }

  const orderFields = activeOrder
    ? {
        orderId: activeOrder.id,
        ...(!activeOrder.isCourier ? { storeId: activeOrder.storeId } : {}),
      }
    : {};

  function runQuick(action: QuickAction) {
    if (!activeOrder) return;
    setOpenQuick(action);
    const key = `${action}-${activeOrder.id}`;
    if (sentQuick[key]) return;
    let ticketId: string | null = null;
    if (action === "store") {
      reportIncident("store_problem", activeOrder.id);
      ticketId = send({
        ...orderFields,
        category: "nav.merchant",
        issue: "ui.riderHelpSheet.storeClosedOrExtremeDelay",
        details: activeOrder.pickedUp ? "riderHelp.hasTheOrder" : "riderHelp.notPickedUp",
      });
    } else if (action === "emergency") {
      reportIncident("safety", activeOrder.id);
      const paused = isOnline && !isPaused && pauseShift(SAFETY_PAUSE_MINUTES);
      ticketId = send({
        ...orderFields,
        category: "ui.riderHelpSheet.incidentsAndSafety",
        issue: "ui.riderHelpSheet.vehicleBreakdownStreetEmergency",
        priority: "urgent",
        details: activeOrder.pickedUp ? "riderHelp.needsRelief" : "riderHelp.notPickedUp",
      });
      if (ticketId) {
        onNotice(
          t(paused ? "riderHelp.urgentSentPaused" : "riderHelp.urgentSent", {
            ticket: ticketId,
            minutes: SAFETY_PAUSE_MINUTES,
            number: ACTIVE_CITY.emergency.primary,
            city: ACTIVE_CITY.name,
          }),
        );
      }
    } else if (action === "customer") {
      ticketId = send({
        ...orderFields,
        category: "nav.customer",
        issue: "ui.riderHelpSheet.customerNotAnsweringWrongAddress",
        details: activeOrder.address,
      });
    } else {
      ticketId = send({
        ...orderFields,
        category: "merchant.orderNumber",
        issue: "ui.riderHelpSheet.problemWithDeliveryPINOrQR",
        details: activeOrder.pickedUp ? "riderHelp.deliveryPinFails" : "riderHelp.pickupPinFails",
      });
    }
    if (ticketId) setSentQuick((current) => ({ ...current, [key]: ticketId as string }));
  }

  const quickActions: { id: QuickAction; icon: typeof Store; title: string; hint: string }[] = [
    {
      id: "store",
      icon: Store,
      title: t("ui.riderHelpSheet.storeClosedOrExtremeDelay"),
      hint: t("ui.riderHelpSheet.alertsSupportIfNotPickedUpYet"),
    },
    {
      id: "emergency",
      icon: AlertTriangle,
      title: t("ui.riderHelpSheet.vehicleBreakdownStreetEmergency"),
      hint: t("ui.riderHelpSheet.value1MinuteSafetyPauseAndUrgentTicket", { value1: SAFETY_PAUSE_MINUTES }),
    },
    {
      id: "customer",
      icon: UserX,
      title: t("ui.riderHelpSheet.customerNotAnsweringWrongAddress"),
      hint: t("ui.riderHelpSheet.recordsYourWaitAndAlertsSupport"),
    },
    {
      id: "pin",
      icon: KeyRound,
      title: t("ui.riderHelpSheet.problemWithDeliveryPINOrQR"),
      hint: t("ui.riderHelpSheet.opensADirectTicketWithSupport"),
    },
  ];

  const categories: { id: Exclude<HelpView, "home">; icon: typeof Store; title: string; hint: string }[] = [
    {
      id: "tickets",
      icon: Ticket,
      title: t("ui.riderHelpSheet.myTicketsAndSupport"),
      hint: pendingCount > 0
        ? t("ui.riderHelpSheet.value1Unresolved", { value1: pendingCount })
        : t("ui.riderHelpSheet.statusAndSupportAnswers"),
    },
    {
      id: "safety",
      icon: ShieldAlert,
      title: t("ui.riderHelpSheet.incidentsAndSafety"),
      hint: t("ui.riderHelpSheet.unsafeAreaVehicleAppNoOrders"),
    },
    {
      id: "payments",
      icon: Coins,
      title: t("ui.riderHelpSheet.piPaymentsAndOMNIRewards"),
      hint: t("ui.riderHelpSheet.feesTipsAndBonuses100Digital"),
    },
    {
      id: "profile",
      icon: Bike,
      title: t("ui.riderHelpSheet.myProfileAndVehicle"),
      hint: t("ui.riderHelpSheet.changeVehicleOrZone"),
    },
    {
      id: "performance",
      icon: TrendingUp,
      title: t("ui.riderHelpSheet.performanceAndGroups"),
      hint: t("ui.riderHelpSheet.automaticPausesAndAppeals"),
    },
  ];

  const detailsField = (
    <label className="flex flex-col gap-1 text-xs font-semibold">
      {t("ui.riderHelpSheet.tellUsMoreOptional")}
      <textarea
        value={details}
        maxLength={300}
        rows={2}
        onChange={(event) => setDetails(event.target.value)}
        className="rounded-xl border border-input bg-background px-3 py-2 text-sm font-normal"
      />
    </label>
  );

  const ticketButton = (
    input: Parameters<typeof send>[0],
    after?: () => void,
    variant: "default" | "outline" = "outline",
  ) => (
    <Button
      key={input.issue}
      type="button"
      variant={variant}
      onClick={() => {
        if (send(input)) after?.();
      }}
      className="h-auto justify-start whitespace-normal rounded-xl py-2.5 text-start"
    >
      {t(input.issue)}
    </Button>
  );

  function renderStoreRelease() {
    if (!activeOrder) return null;
    if (activeOrder.pickedUp) {
      return (
        <p className="text-xs text-muted-foreground">
          {t("ui.riderHelpSheet.youAlreadyPickedItUpItCannot")}
        </p>
      );
    }
    if (storeWait.canRelease) {
      return (
        <Button
          type="button"
          onClick={() => {
            const text = onReleaseStoreDelay();
            setResult({ ok: true, text });
          }}
          className="rounded-xl bg-pi-violet-700 text-white hover:bg-pi-violet-700"
        >
          {t("ui.riderHelpSheet.releaseWithoutPenalty")}
        </Button>
      );
    }
    return (
      <div className="flex flex-col gap-2">
        {!storeWait.arrived ? (
          <Button type="button" variant="outline" onClick={onConfirmArrival} className="rounded-xl">
            {t("ui.riderHelpSheet.confirmArrivalAtTheStore")}
          </Button>
        ) : (
          <p className="text-xs text-muted-foreground">
            {t("ui.riderHelpSheet.waitValue1AtTheStoreToRelease", { value1: storeWait.remainingLabel })}
          </p>
        )}
        {demoMode && storeWait.arrived && (
          <button
            type="button"
            onClick={onSimulateWait}
            className="text-left text-xs font-semibold text-pi-violet-700 underline underline-offset-2"
          >
            {t("ui.riderHelpSheet.simulate4MinuteWaitDemo")}
          </button>
        )}
      </div>
    );
  }

  function renderHome() {
    return (
      <div className="flex flex-col gap-4 p-4">
        {activeOrder && (
          <section className="flex flex-col gap-2 rounded-2xl border-2 border-pi-violet-700 bg-pi-violet-700/5 p-3">
            <p className="text-sm font-bold text-pi-violet-700">
              {t("ui.riderHelpSheet.helpWithCurrentOrderValue1", { value1: activeOrder.id })}
            </p>
            {quickActions.map(({ id, icon: Icon, title, hint }) => {
              const sent = sentQuick[`${id}-${activeOrder.id}`];
              return (
                <div key={id} className="flex flex-col gap-2 rounded-xl border border-border bg-card p-3">
                  <button
                    type="button"
                    onClick={() => runQuick(id)}
                    className="flex items-start gap-3 text-left"
                  >
                    <Icon
                      className={`mt-0.5 size-5 shrink-0 ${id === "emergency" ? "text-destructive" : "text-pi-violet-700"}`}
                      aria-hidden="true"
                    />
                    <span className="min-w-0">
                      <span className="block text-sm font-semibold">{title}</span>
                      <span className="block text-xs text-muted-foreground">
                        {sent ? t("ui.riderHelpSheet.sentTicketValue1", { value1: sent }) : hint}
                      </span>
                    </span>
                  </button>
                  {openQuick === "store" && id === "store" && renderStoreRelease()}
                </div>
              );
            })}
            <button
              type="button"
              onClick={onOpenReassignment}
              className="text-left text-xs font-semibold text-muted-foreground underline underline-offset-2"
            >
              {t("ui.riderHelpSheet.otherPersonalProblemReassignTheOrderWith")}
            </button>
          </section>
        )}

        <ReportProblem source="rider" actorId={riderId} sound={soundOn} demo={demoMode} send={sendReport} />
        <nav aria-label={t("ui.riderHelpSheet.helpCategories")}>
          <ul className="flex flex-col divide-y divide-border rounded-2xl border border-border bg-card">
            {categories.map(({ id, icon: Icon, title, hint }) => (
              <li key={id}>
                <button
                  type="button"
                  onClick={() => {
                    nav.open(`help/${id}`);
                    setResult(null);
                  }}
                  className="flex w-full items-center gap-3 px-4 py-3 text-left"
                >
                  <Icon className="size-5 shrink-0 text-pi-violet-700" aria-hidden="true" />
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-semibold">{title}</span>
                    <span className="block text-xs text-muted-foreground">{hint}</span>
                  </span>
                  <ChevronRight className="size-4 text-muted-foreground" aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        </nav>
        <a
          href={`tel:${ACTIVE_CITY.emergency.primary}`}
          className="flex items-center justify-between gap-3 rounded-2xl border border-destructive/40 bg-destructive/5 px-4 py-3 text-destructive"
        >
          <span>
            <span className="block text-sm font-bold">
              {t("ui.riderHelpSheet.emergencyInValue1CallValue2", { value1: ACTIVE_CITY.name, value2: ACTIVE_CITY.emergency.primary })}
            </span>
            <span className="block text-xs">
              {t("ui.riderHelpSheet.localEmergencyServicesValue1", {
                value1: ACTIVE_CITY.emergency.services
                  .map(({ number, use }) => `${number} ${t(`emergency.${use}`)}`)
                  .join(" · "),
              })}
            </span>
          </span>
          <AlertTriangle className="size-5 shrink-0" aria-hidden="true" />
        </a>
        <p className="text-xs text-muted-foreground">
          {t("ui.riderHelpSheet.omnidropRuns100OnPiNoCash")}
        </p>
      </div>
    );
  }

  function renderTickets() {
    return (
      <SupportTicketList
        tickets={myTickets}
        emptyText={t("ui.riderHelpSheet.youHaveNotSentTicketsYet")}
      />
    );
  }

  function renderSafety() {
    return (
      <div className="flex flex-col gap-2">
        {detailsField}
        {ticketButton({
          category: "ui.riderHelpSheet.incidentsAndSafety",
          issue: "ui.riderHelpSheet.unsafeArea",
          priority: "urgent",
        }, () => reportIncident("safety"))}
        {(["vehicleBreakdown", "appFailure", "iAmNotGettingOrders"] as const).map((issue) =>
          ticketButton({
            category: "ui.riderHelpSheet.incidentsAndSafety",
            issue: `ui.riderHelpSheet.${issue}`,
          }))}
      </div>
    );
  }

  function renderPayments() {
    const items = [
      [
        t("ui.riderHelpSheet.distanceFee"),
        t("ui.riderHelpSheet.eachDeliveryPaysABasePlusAn"),
      ],
      [
        t("ui.riderHelpSheet.tipsInPi"),
        t("ui.riderHelpSheet.tipsWillArriveInPiFromThe"),
      ],
      [
        t("ui.riderHelpSheet.bonusesAndOMNI"),
        t("ui.riderHelpSheet.thePerformanceBonusDependsOnYourLevel"),
      ],
      [
        t("riderHelp.digital"),
        t("ui.riderHelpSheet.noStreetCashOrBankAccountsIn"),
      ],
    ];
    return (
      <div className="flex flex-col gap-2">
        {items.map(([title, text]) => (
          <article key={title} className="rounded-2xl border border-border bg-card p-3">
            <p className="text-sm font-semibold">{title}</p>
            <p className="mt-1 text-xs text-muted-foreground">{text}</p>
          </article>
        ))}
        {detailsField}
        {ticketButton({
          category: "ui.riderHelpSheet.piPaymentsAndOMNIRewards",
          issue: "ui.riderHelpSheet.askAboutAPaymentOrReward",
        })}
      </div>
    );
  }

  function renderProfile() {
    const vehicles: readonly RiderVehicle[] = ["bike", "motorcycle", "car"];
    return (
      <div className="flex flex-col gap-3">
        <label className="flex flex-col gap-1 text-xs font-semibold">
          {t("ui.riderHelpSheet.newVehicle")}
          <select
            value={vehicle}
            onChange={(event) => setVehicle(event.target.value as RiderVehicle)}
            className="rounded-xl border border-input bg-background px-3 py-2 text-sm font-normal"
          >
            {vehicles.map((option) => (
              <option key={option} value={option}>
                {t(`ui.riderHelpSheet.${option}`)}
              </option>
            ))}
          </select>
        </label>
        {ticketButton({
          category: "ui.riderHelpSheet.myProfileAndVehicle",
          issue: "ui.riderHelpSheet.requestVehicleChange",
          details: `ui.riderHelpSheet.${vehicle}`,
        }, undefined, "default")}
        <label className="flex flex-col gap-1 text-xs font-semibold">
          {t("ui.riderHelpSheet.preferredZone")}
          <select
            value={zone}
            onChange={(event) => setZone(event.target.value as RiderZoneId)}
            className="rounded-xl border border-input bg-background px-3 py-2 text-sm font-normal"
          >
            {RIDER_ZONES.map((option) => (
              <option key={option.id} value={option.id}>
                {option.name}
              </option>
            ))}
          </select>
        </label>
        {ticketButton({
          category: "ui.riderHelpSheet.myProfileAndVehicle",
          issue: "ui.riderHelpSheet.requestZoneUpdate",
          details: RIDER_ZONES.find((item) => item.id === zone)?.name ?? zone,
        })}
        <p className="text-xs text-muted-foreground">
          {t("ui.riderHelpSheet.supportReviewsTheRequestInsuranceAndDocuments")}
        </p>
      </div>
    );
  }

  function renderPerformance() {
    return (
      <div className="flex flex-col gap-3">
        <article className="rounded-2xl border border-border bg-card p-3 text-xs text-muted-foreground">
          <p className="text-sm font-semibold text-foreground">
            {t("ui.riderHelpSheet.whyWasIPaused")}
          </p>
          <p className="mt-1">
            {t("ui.riderHelpSheet.ifYouRejectValue1OrdersInA", { value1: AUTO_PAUSE_REJECTION_LIMIT })}
          </p>
        </article>
        <p className="text-xs font-semibold">
          {t("ui.riderHelpSheet.reviewsOnYourAccount")} ({autoPauseReviews.length})
        </p>
        {autoPauseReviews.length === 0 ? (
          <p className="text-xs text-muted-foreground">{t("ui.riderHelpSheet.noRecentReviews")}</p>
        ) : (
          <ul className="flex flex-col gap-1 text-xs">
            {autoPauseReviews.slice(0, 5).map((review) => (
              <li key={review.id} className="rounded-xl bg-secondary/60 p-2">
                {savedNote(review.note, t)}
              </li>
            ))}
          </ul>
        )}
        {detailsField}
        {ticketButton({
          category: "ui.riderHelpSheet.performanceAndGroups",
          issue: "ui.riderHelpSheet.sendReviewAppeal",
          ...(!details.trim() && autoPauseReviews[0] ? { details: autoPauseReviews[0].note } : {}),
          appeal: true,
        }, undefined, "default")}
        <p className="text-xs text-muted-foreground">
          {t("ui.riderHelpSheet.appealsAreDecidedByTheMainModerator")}
        </p>
      </div>
    );
  }

  const current = categories.find((item) => item.id === view);

  return (
    <Sheet
      open={open}
      onOpenChange={(next) => {
        onOpenChange(next);
        if (!next) {
          setResult(null);
          setOpenQuick(null);
        }
      }}
    >
      <SheetContent
        side="bottom"
        closeLabel={t("ui.riderHelpSheet.close")}
        className="mx-auto h-[90dvh] w-full max-w-md gap-0 overflow-y-auto rounded-t-3xl p-0 pb-[var(--omni-bottom-safe)]"
      >
        <SheetHeader className="border-b border-border p-4 pr-14 text-left">
          <OmniBackButton />
          <SheetTitle className="flex items-center gap-2">
            <LifeBuoy className="size-5 text-pi-violet-700" aria-hidden="true" />
            {current ? current.title : t("ui.riderHelpSheet.helpCenter")}
          </SheetTitle>
          <SheetDescription>
            {t("ui.riderHelpSheet.everyRequestReachesSupportInAdmin")}
          </SheetDescription>
        </SheetHeader>
        {result && (
          <p
            role="status"
            className={`mx-4 mt-4 rounded-xl p-3 text-xs ${
              result.ok ? "bg-pi-violet-700/10 text-pi-violet-700" : "bg-destructive/10 text-destructive"
            }`}
          >
            {result.text}
          </p>
        )}
        {view === "home" ? (
          renderHome()
        ) : (
          <div className="p-4">
            {view === "tickets"
              ? renderTickets()
              : view === "safety"
                ? renderSafety()
                : view === "payments"
                  ? renderPayments()
                  : view === "profile"
                    ? renderProfile()
                    : renderPerformance()}
          </div>
        )}
        <OmniBackButton variant="floating" />
      </SheetContent>
    </Sheet>
  );
}
