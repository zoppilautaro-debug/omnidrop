"use client";

import { getSupportTicketStatus, type SupportTicket } from "@/lib/omnidrop/store";
import { useTranslation } from "@/lib/i18n";

/**
 * Tickets someone sent, with their real status (Abierto / En revisión /
 * Resuelto) and the answers from Support. Shared by Rider ("Mis Tickets"),
 * Customer and Store ("Mis reclamos"). Category and issue may be i18n keys
 * (Customer) or plain text (Rider, Store): t() returns plain text unchanged.
 */
export function SupportTicketList({
  tickets,
  emptyText,
}: {
  tickets: SupportTicket[];
  emptyText?: string;
}) {
  const { language, t } = useTranslation();
  const es = language === "es";
  const sorted = [...tickets].sort((a, b) => b.createdAt - a.createdAt);
  const statusLabel = {
    open: es ? "Abierto" : "Open",
    in_review: es ? "En revisión" : "In review",
    resolved: es ? "Resuelto" : "Resolved",
  } as const;
  const statusStyle = {
    open: "bg-[#FFF3D9] text-[#704A00]",
    in_review: "bg-[#593B8B]/10 text-[#593B8B]",
    resolved: "bg-secondary text-muted-foreground",
  } as const;
  const formatDateTime = (at: number) =>
    new Date(at).toLocaleString(es ? "es-AR" : "en-US", {
      dateStyle: "short",
      timeStyle: "short",
    });

  if (sorted.length === 0) {
    return (
      <p className="rounded-2xl border border-dashed border-border p-4 text-center text-xs text-muted-foreground">
        {emptyText ?? (es ? "Todavía no enviaste reclamos." : "You have not sent any requests yet.")}
      </p>
    );
  }

  return (
    <ul className="flex flex-col gap-2">
      {sorted.map((ticket) => {
        const status = getSupportTicketStatus(ticket);
        const replies = ticket.replies ?? [];
        return (
          <li key={ticket.id} className="flex flex-col gap-1.5 rounded-2xl border border-border bg-card p-3">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                  {t(ticket.category)}
                </p>
                <p className="text-sm font-semibold">{t(ticket.issue)}</p>
                <p className="text-[11px] text-muted-foreground">
                  {ticket.id}
                  {ticket.orderId ? ` · ${ticket.orderId}` : ""} · {formatDateTime(ticket.createdAt)}
                </p>
              </div>
              <span
                className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold ${statusStyle[status]}`}
              >
                {statusLabel[status]}
              </span>
            </div>
            {ticket.priority === "urgent" && (
              <span className="w-fit rounded-full bg-destructive/10 px-2 py-0.5 text-[10px] font-bold text-destructive">
                {es ? "Urgente" : "Urgent"}
              </span>
            )}
            {replies.map((reply) => (
              <p key={reply.id} className="rounded-xl bg-[#593B8B]/5 p-2 text-xs">
                <span className="font-semibold text-[#593B8B]">{reply.author}:</span> {reply.text}
                <span className="block text-[10px] text-muted-foreground">
                  {formatDateTime(reply.at)}
                </span>
              </p>
            ))}
            {status !== "resolved" && replies.length === 0 && (
              <p className="text-[11px] text-muted-foreground">
                {es ? "Esperando respuesta de Soporte." : "Waiting for Support."}
              </p>
            )}
            {status === "resolved" && ticket.resolvedAt !== undefined && (
              <p className="text-[11px] text-muted-foreground">
                {es ? "Resuelto el" : "Resolved on"} {formatDateTime(ticket.resolvedAt)}
              </p>
            )}
          </li>
        );
      })}
    </ul>
  );
}
