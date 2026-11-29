"use client";

import { useState } from "react";
import {
  AlertTriangle,
  ArrowLeft,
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
import {
  getSupportTicketStatus,
  useOmnidrop,
  type CreateSupportTicketInput,
} from "@/lib/omnidrop/store";

type HelpView = "home" | "tickets" | "safety" | "payments" | "profile" | "performance";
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
  language,
  activeOrder,
  isPaused,
  storeWait,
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
  language: "es" | "en";
  /** Order the rider is working on, if any. */
  activeOrder: Order | null;
  isPaused: boolean;
  /** Store-delay rule: arrive, wait 4 minutes, then release without penalty. */
  storeWait: { arrived: boolean; remainingLabel: string; canRelease: boolean };
  demoMode: boolean;
  onConfirmArrival: () => void;
  onSimulateWait: () => void;
  /** Releases the order without penalty (store delay); returns the notice. */
  onReleaseStoreDelay: () => string;
  /** Opens the previous reassignment flow (own problem, with penalty). */
  onOpenReassignment: () => void;
  onNotice: (text: string) => void;
}) {
  const { createSupportTicket, supportTickets } = useOmnidrop();
  const { isOnline, pauseShift, reportIncident, riderMetrics, riderProfiles } =
    useRiderOperations();
  const [view, setView] = useState<HelpView>("home");
  const [details, setDetails] = useState("");
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);
  const [sentQuick, setSentQuick] = useState<Record<string, string>>({});
  const [openQuick, setOpenQuick] = useState<QuickAction | null>(null);
  const [vehicle, setVehicle] = useState<RiderVehicle>(
    riderProfiles[riderId]?.vehicle ?? "bike",
  );
  const [zone, setZone] = useState<RiderZoneId>(RIDER_ZONES[0].id);
  const es = language === "es";
  const tx = (spanish: string, english: string) => (es ? spanish : english);

  const myTickets = supportTickets
    .filter(
      (ticket) =>
        ticket.source === "rider" &&
        (ticket.riderId === riderId || ticket.riderId === undefined),
    )
    .sort((a, b) => b.createdAt - a.createdAt);
  const pendingCount = myTickets.filter(
    (ticket) => getSupportTicketStatus(ticket) !== "resolved",
  ).length;
  const autoPauseReviews = riderMetrics[riderId]?.accountReviews ?? [];

  function send(
    input: Omit<CreateSupportTicketInput, "source" | "riderId" | "details"> & {
      details: string;
    },
  ): string | null {
    const extra = details.trim();
    const response = createSupportTicket({
      ...input,
      source: "rider",
      riderId,
      details: (extra ? `${input.details} · Rider: ${extra}` : input.details).slice(0, 500),
    });
    if (!response.ok || !response.ticketId) {
      setResult({
        ok: false,
        text: tx("No se pudo enviar el ticket. Probá de nuevo.", "Could not send the ticket. Try again."),
      });
      return null;
    }
    setDetails("");
    const text = tx(
      `Ticket ${response.ticketId} enviado a Soporte. Seguilo en "Mis Tickets".`,
      `Ticket ${response.ticketId} sent to Support. Follow it in "My tickets".`,
    );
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
    const now = new Date().toLocaleTimeString("es-AR", { hour: "2-digit", minute: "2-digit" });
    let ticketId: string | null = null;
    if (action === "store") {
      reportIncident("store_problem", activeOrder.id);
      ticketId = send({
        ...orderFields,
        category: "Comercio",
        issue: "Comercio cerrado o demora extrema",
        details: activeOrder.pickedUp
          ? "Problema con el comercio después del retiro."
          : `Aviso del rider a las ${now}: el comercio está cerrado o el pedido no sale.`,
      });
    } else if (action === "emergency") {
      reportIncident("safety", activeOrder.id);
      const paused = isOnline && !isPaused && pauseShift(SAFETY_PAUSE_MINUTES);
      ticketId = send({
        ...orderFields,
        category: "Incidentes y Seguridad",
        issue: "Rotura de vehículo / Emergencia en calle",
        priority: "urgent",
        details: `${
          activeOrder.pickedUp
            ? "El rider tiene el pedido en custodia: se necesita relevo de custodia."
            : "Pedido todavía sin retirar."
        } Pausa de seguridad ${paused ? `de ${SAFETY_PAUSE_MINUTES} min activada` : "no aplicada (ya en pausa o sin turno)"}. Hora ${now}.`,
      });
      if (ticketId) {
        onNotice(
          tx(
            `🚨 Ticket urgente ${ticketId} enviado. ${paused ? `Pausa de seguridad de ${SAFETY_PAUSE_MINUTES} min activada.` : ""} Si estás en peligro, llamá al 911.`,
            `🚨 Urgent ticket ${ticketId} sent. ${paused ? `Safety pause of ${SAFETY_PAUSE_MINUTES} min started.` : ""} If you are in danger, call 911.`,
          ),
        );
      }
    } else if (action === "customer") {
      ticketId = send({
        ...orderFields,
        category: "Cliente",
        issue: "Cliente no responde / Dirección incorrecta",
        details: `El rider espera en el domicilio desde las ${now}. Dirección: ${activeOrder.address}.`,
      });
    } else {
      ticketId = send({
        ...orderFields,
        category: "Pedido",
        issue: "Problema con PIN o QR de entrega",
        details: activeOrder.pickedUp
          ? "El PIN de entrega del cliente no funciona."
          : "El PIN o QR de retiro del comercio no funciona.",
      });
    }
    if (ticketId) setSentQuick((current) => ({ ...current, [key]: ticketId as string }));
  }

  const quickActions: { id: QuickAction; icon: typeof Store; title: string; hint: string }[] = [
    {
      id: "store",
      icon: Store,
      title: tx("Comercio cerrado o demora extrema", "Store closed or extreme delay"),
      hint: tx(
        "Avisa a Soporte. Si aún no retiraste, podés liberar sin penalización tras 4 min de espera.",
        "Alerts Support. If not picked up yet, release without penalty after a 4-minute wait.",
      ),
    },
    {
      id: "emergency",
      icon: AlertTriangle,
      title: tx("Rotura de vehículo / Emergencia en calle", "Vehicle breakdown / Street emergency"),
      hint: tx(
        `Pausa de seguridad de ${SAFETY_PAUSE_MINUTES} min y ticket urgente para relevo de custodia.`,
        `${SAFETY_PAUSE_MINUTES}-minute safety pause and urgent ticket for a custody handover.`,
      ),
    },
    {
      id: "customer",
      icon: UserX,
      title: tx("Cliente no responde / Dirección incorrecta", "Customer not answering / Wrong address"),
      hint: tx("Registra tu espera y avisa a Soporte.", "Records your wait and alerts Support."),
    },
    {
      id: "pin",
      icon: KeyRound,
      title: tx("Problema con PIN o QR de entrega", "Problem with delivery PIN or QR"),
      hint: tx("Abre un ticket directo con Soporte.", "Opens a direct ticket with Support."),
    },
  ];

  const categories: { id: Exclude<HelpView, "home">; icon: typeof Store; title: string; hint: string }[] = [
    {
      id: "tickets",
      icon: Ticket,
      title: tx("Mis Tickets y Soporte", "My tickets and support"),
      hint: pendingCount > 0
        ? tx(`${pendingCount} sin resolver`, `${pendingCount} unresolved`)
        : tx("Estado y respuestas de Soporte", "Status and Support answers"),
    },
    {
      id: "safety",
      icon: ShieldAlert,
      title: tx("Incidentes y Seguridad", "Incidents and safety"),
      hint: tx("Zona insegura, vehículo, app, no recibo pedidos", "Unsafe area, vehicle, app, no orders"),
    },
    {
      id: "payments",
      icon: Coins,
      title: tx("Pagos Pi y Recompensas $OMNI", "Pi payments and $OMNI rewards"),
      hint: tx("Tarifas, propinas y bonos: 100% digital", "Fees, tips and bonuses: 100% digital"),
    },
    {
      id: "profile",
      icon: Bike,
      title: tx("Mi Perfil y Vehículo", "My profile and vehicle"),
      hint: tx("Cambio de vehículo o de zona", "Change vehicle or zone"),
    },
    {
      id: "performance",
      icon: TrendingUp,
      title: tx("Rendimiento y Grupos", "Performance and groups"),
      hint: tx("Pausas automáticas y apelaciones", "Automatic pauses and appeals"),
    },
  ];

  const detailsField = (
    <label className="flex flex-col gap-1 text-xs font-semibold">
      {tx("Contanos más (opcional)", "Tell us more (optional)")}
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
    label: string,
    input: Parameters<typeof send>[0],
    after?: () => void,
    variant: "default" | "outline" = "outline",
  ) => (
    <Button
      key={label}
      type="button"
      variant={variant}
      onClick={() => {
        if (send(input)) after?.();
      }}
      className="h-auto justify-start whitespace-normal rounded-xl py-2.5 text-left"
    >
      {label}
    </Button>
  );

  function renderStoreRelease() {
    if (!activeOrder) return null;
    if (activeOrder.pickedUp) {
      return (
        <p className="text-xs text-muted-foreground">
          {tx(
            "Ya retiraste el pedido: no se libera. Soporte coordina relevo, devolución o entrega.",
            "You already picked it up: it cannot be released. Support arranges a handover, return or delivery.",
          )}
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
          className="rounded-xl bg-violet-600 text-white hover:bg-violet-700"
        >
          {tx("Liberar sin penalización", "Release without penalty")}
        </Button>
      );
    }
    return (
      <div className="flex flex-col gap-2">
        {!storeWait.arrived ? (
          <Button type="button" variant="outline" onClick={onConfirmArrival} className="rounded-xl">
            {tx("Confirmar llegada al local", "Confirm arrival at the store")}
          </Button>
        ) : (
          <p className="text-xs text-muted-foreground">
            {tx(
              `Esperá ${storeWait.remainingLabel} en el local para liberar sin penalización.`,
              `Wait ${storeWait.remainingLabel} at the store to release without penalty.`,
            )}
          </p>
        )}
        {demoMode && storeWait.arrived && (
          <button
            type="button"
            onClick={onSimulateWait}
            className="text-left text-xs font-semibold text-violet-700 underline underline-offset-2"
          >
            {tx("Simular 4 min de espera (Demo)", "Simulate 4-minute wait (Demo)")}
          </button>
        )}
      </div>
    );
  }

  function renderHome() {
    return (
      <div className="flex flex-col gap-4 p-4">
        {activeOrder && (
          <section className="flex flex-col gap-2 rounded-2xl border-2 border-[#593B8B] bg-[#593B8B]/5 p-3">
            <p className="text-sm font-bold text-[#593B8B]">
              {tx(`Ayuda con pedido actual (#${activeOrder.id})`, `Help with current order (#${activeOrder.id})`)}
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
                      className={`mt-0.5 size-5 shrink-0 ${id === "emergency" ? "text-destructive" : "text-[#593B8B]"}`}
                      aria-hidden="true"
                    />
                    <span className="min-w-0">
                      <span className="block text-sm font-semibold">{title}</span>
                      <span className="block text-[11px] text-muted-foreground">
                        {sent ? tx(`Enviado · ticket ${sent}`, `Sent · ticket ${sent}`) : hint}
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
              {tx(
                "Otro problema propio: reasignar el pedido (con penalidad)",
                "Other personal problem: reassign the order (with penalty)",
              )}
            </button>
          </section>
        )}

        <nav aria-label={tx("Categorías de ayuda", "Help categories")}>
          <ul className="flex flex-col divide-y divide-border rounded-2xl border border-border bg-card">
            {categories.map(({ id, icon: Icon, title, hint }) => (
              <li key={id}>
                <button
                  type="button"
                  onClick={() => {
                    setView(id);
                    setResult(null);
                  }}
                  className="flex w-full items-center gap-3 px-4 py-3 text-left"
                >
                  <Icon className="size-5 shrink-0 text-[#593B8B]" aria-hidden="true" />
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-semibold">{title}</span>
                    <span className="block text-[11px] text-muted-foreground">{hint}</span>
                  </span>
                  <ChevronRight className="size-4 text-muted-foreground" aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        </nav>
        <p className="text-[11px] text-muted-foreground">
          {tx(
            "OmniDrop opera 100% en Pi: no hay efectivo ni bancos. Emergencias reales: llamá al 911.",
            "OmniDrop runs 100% on Pi: no cash and no banks. Real emergencies: call 911.",
          )}
        </p>
      </div>
    );
  }

  function renderTickets() {
    const statusLabel = {
      open: tx("Abierto", "Open"),
      in_review: tx("En revisión", "In review"),
      resolved: tx("Resuelto", "Resolved"),
    } as const;
    const statusStyle = {
      open: "bg-[#FFF3D9] text-[#704A00]",
      in_review: "bg-[#593B8B]/10 text-[#593B8B]",
      resolved: "bg-secondary text-muted-foreground",
    } as const;
    return myTickets.length === 0 ? (
      <p className="rounded-2xl border border-dashed border-border p-4 text-center text-xs text-muted-foreground">
        {tx("Todavía no enviaste tickets.", "You have not sent tickets yet.")}
      </p>
    ) : (
      <ul className="flex flex-col gap-2">
        {myTickets.map((ticket) => {
          const status = getSupportTicketStatus(ticket);
          return (
            <li key={ticket.id} className="flex flex-col gap-1.5 rounded-2xl border border-border bg-card p-3">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-sm font-semibold">{ticket.issue}</p>
                  <p className="text-[11px] text-muted-foreground">
                    {ticket.id}
                    {ticket.orderId ? ` · ${ticket.orderId}` : ""} ·{" "}
                    {new Date(ticket.createdAt).toLocaleString(es ? "es-AR" : "en-US", {
                      dateStyle: "short",
                      timeStyle: "short",
                    })}
                  </p>
                </div>
                <span className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold ${statusStyle[status]}`}>
                  {statusLabel[status]}
                </span>
              </div>
              {ticket.priority === "urgent" && (
                <span className="w-fit rounded-full bg-destructive/10 px-2 py-0.5 text-[10px] font-bold text-destructive">
                  {tx("Urgente", "Urgent")}
                </span>
              )}
              {(ticket.replies ?? []).map((reply) => (
                <p key={reply.id} className="rounded-xl bg-[#593B8B]/5 p-2 text-xs">
                  <span className="font-semibold text-[#593B8B]">{reply.author}:</span> {reply.text}
                </p>
              ))}
              {status !== "resolved" && (ticket.replies ?? []).length === 0 && (
                <p className="text-[11px] text-muted-foreground">
                  {tx("Esperando respuesta de Soporte.", "Waiting for Support.")}
                </p>
              )}
            </li>
          );
        })}
      </ul>
    );
  }

  function renderSafety() {
    return (
      <div className="flex flex-col gap-2">
        {detailsField}
        {ticketButton(tx("🚧 Zona insegura", "🚧 Unsafe area"), {
          category: "Incidentes y Seguridad",
          issue: "Zona insegura",
          details: "El rider reporta una zona insegura.",
          priority: "urgent",
        }, () => reportIncident("safety"))}
        {ticketButton(tx("🔧 Rotura de vehículo", "🔧 Vehicle breakdown"), {
          category: "Incidentes y Seguridad",
          issue: "Rotura de vehículo",
          details: "El rider reporta una rotura de vehículo sin pedido activo.",
        })}
        {ticketButton(tx("📱 Falla en la app", "📱 App failure"), {
          category: "Incidentes y Seguridad",
          issue: "Falla en la app",
          details: "El rider reporta una falla en la app.",
        })}
        {ticketButton(tx("📭 No recibo pedidos", "📭 I am not getting orders"), {
          category: "Incidentes y Seguridad",
          issue: "No recibo pedidos",
          details: `El rider no recibe pedidos (turno ${isOnline ? "activo" : "sin iniciar"}).`,
        })}
      </div>
    );
  }

  function renderPayments() {
    const items = [
      [
        tx("Tarifa por distancia", "Distance fee"),
        tx(
          "Cada envío paga una base más un monto por km según la distancia del comercio al cliente.",
          "Each delivery pays a base plus an amount per km from the store to the customer.",
        ),
      ],
      [
        tx("Propinas en Pi", "Tips in Pi"),
        tx(
          "Las propinas llegarán en Pi desde la app del cliente, nunca en efectivo (función en preparación).",
          "Tips will arrive in Pi from the customer's app, never in cash (coming soon).",
        ),
      ],
      [
        tx("Bonos y $OMNI", "Bonuses and $OMNI"),
        tx(
          "El bono de rendimiento depende de tu nivel; los $OMNI se suman por entregas y desafíos.",
          "The performance bonus depends on your level; $OMNI comes from deliveries and challenges.",
        ),
      ],
      [
        tx("100% digital", "100% digital"),
        tx(
          "No manejás efectivo en la calle ni cuentas bancarias. En la demo los montos son cálculos locales; los pagos reales llegan con Pi Testnet.",
          "No street cash or bank accounts. In the demo amounts are local calculations; real payouts come with Pi Testnet.",
        ),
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
        {ticketButton(tx("Consultar sobre un pago o recompensa", "Ask about a payment or reward"), {
          category: "Pagos Pi y Recompensas $OMNI",
          issue: "Consulta de pago o recompensa",
          details: "El rider tiene una consulta sobre un pago o recompensa.",
        })}
      </div>
    );
  }

  function renderProfile() {
    const vehicleNames: Record<RiderVehicle, string> = {
      bike: tx("Bici", "Bike"),
      motorcycle: tx("Moto", "Motorcycle"),
      car: tx("Auto", "Car"),
    };
    return (
      <div className="flex flex-col gap-3">
        <label className="flex flex-col gap-1 text-xs font-semibold">
          {tx("Nuevo vehículo", "New vehicle")}
          <select
            value={vehicle}
            onChange={(event) => setVehicle(event.target.value as RiderVehicle)}
            className="rounded-xl border border-input bg-background px-3 py-2 text-sm font-normal"
          >
            {(Object.keys(vehicleNames) as RiderVehicle[]).map((option) => (
              <option key={option} value={option}>
                {vehicleNames[option]}
              </option>
            ))}
          </select>
        </label>
        {ticketButton(tx("Solicitar cambio de vehículo", "Request vehicle change"), {
          category: "Mi Perfil y Vehículo",
          issue: `Cambio de vehículo a ${vehicleNames[vehicle]}`,
          details: `Vehículo actual: ${vehicleNames[riderProfiles[riderId]?.vehicle ?? "bike"]}. Solicita: ${vehicleNames[vehicle]}.`,
        }, undefined, "default")}
        <label className="flex flex-col gap-1 text-xs font-semibold">
          {tx("Zona preferida", "Preferred zone")}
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
        {ticketButton(tx("Solicitar actualización de zona", "Request zone update"), {
          category: "Mi Perfil y Vehículo",
          issue: "Actualización de zona",
          details: `Zona solicitada: ${RIDER_ZONES.find((item) => item.id === zone)?.name ?? zone}.`,
        })}
        <p className="text-[11px] text-muted-foreground">
          {tx(
            "Soporte revisa la solicitud (seguro y documentación) antes de aplicarla.",
            "Support reviews the request (insurance and documents) before applying it.",
          )}
        </p>
      </div>
    );
  }

  function renderPerformance() {
    return (
      <div className="flex flex-col gap-3">
        <article className="rounded-2xl border border-border bg-card p-3 text-xs text-muted-foreground">
          <p className="text-sm font-semibold text-foreground">
            {tx("¿Por qué me pausaron?", "Why was I paused?")}
          </p>
          <p className="mt-1">
            {tx(
              `Si rechazás ${AUTO_PAUSE_REJECTION_LIMIT} pedidos seguidos mientras repartís, se activa una pausa automática de 10 min y queda una revisión en tu cuenta. Cada pausa automática resta puntos para tu Grupo semanal.`,
              `If you reject ${AUTO_PAUSE_REJECTION_LIMIT} orders in a row while delivering, a 10-minute automatic pause starts and a review is recorded. Each automatic pause lowers your weekly Group score.`,
            )}
          </p>
        </article>
        <p className="text-xs font-semibold">
          {tx("Revisiones en tu cuenta", "Reviews on your account")} ({autoPauseReviews.length})
        </p>
        {autoPauseReviews.length === 0 ? (
          <p className="text-xs text-muted-foreground">{tx("Sin revisiones recientes.", "No recent reviews.")}</p>
        ) : (
          <ul className="flex flex-col gap-1 text-xs">
            {autoPauseReviews.slice(0, 5).map((review) => (
              <li key={review.id} className="rounded-xl bg-secondary/60 p-2">
                {review.note}
              </li>
            ))}
          </ul>
        )}
        {detailsField}
        {ticketButton(tx("Enviar apelación de revisión", "Send review appeal"), {
          category: "Rendimiento y Grupos",
          issue: "Apelación de pausa automática o grupo",
          details: autoPauseReviews[0]
            ? `Apela: ${autoPauseReviews[0].note}`
            : "El rider apela su grupo semanal.",
          appeal: true,
        }, undefined, "default")}
        <p className="text-[11px] text-muted-foreground">
          {tx("Las apelaciones las resuelve el Moderador Principal.", "Appeals are decided by the Main Moderator.")}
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
          setView("home");
          setResult(null);
          setOpenQuick(null);
        }
      }}
    >
      <SheetContent
        side="bottom"
        closeLabel={tx("Cerrar", "Close")}
        className="mx-auto h-[90dvh] w-full max-w-md gap-0 overflow-y-auto rounded-t-3xl p-0"
      >
        <SheetHeader className="border-b border-border p-4 pr-14 text-left">
          {view !== "home" && (
            <Button
              type="button"
              variant="ghost"
              onClick={() => {
                setView("home");
                setResult(null);
              }}
              className="w-fit justify-start px-0 text-[#593B8B]"
            >
              <ArrowLeft className="size-4" aria-hidden="true" />
              {tx("Centro de Ayuda", "Help Center")}
            </Button>
          )}
          <SheetTitle className="flex items-center gap-2">
            <LifeBuoy className="size-5 text-[#593B8B]" aria-hidden="true" />
            {current ? current.title : tx("Centro de Ayuda", "Help Center")}
          </SheetTitle>
          <SheetDescription>
            {tx("Cada pedido de ayuda llega a Soporte en /admin.", "Every request reaches Support in /admin.")}
          </SheetDescription>
        </SheetHeader>
        {result && (
          <p
            role="status"
            className={`mx-4 mt-4 rounded-xl p-3 text-xs ${
              result.ok ? "bg-[#593B8B]/10 text-[#593B8B]" : "bg-destructive/10 text-destructive"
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
      </SheetContent>
    </Sheet>
  );
}
