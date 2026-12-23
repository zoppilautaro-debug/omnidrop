"use client";

import { getSupportTicketStatus, type SupportTicket } from "@/lib/omnidrop/store";
import { useTranslation } from "@/lib/i18n";
import { formatLocale } from "@/lib/i18n/languages";

/**
 * Tickets someone sent, with their real status (Abierto / En revisión /
 * Resuelto) and the answers from Support. Shared by Rider ("Mis Tickets"),
 * Customer and Store ("Mis reclamos"). Category, issue and the author's role
 * are keys of the texts; t() returns plain text (older tickets) unchanged.
 */
export function SupportTicketList({
  tickets,
  emptyText,
}: {
  tickets: SupportTicket[];
  emptyText?: string;
}) {
  const { locale, t } = useTranslation();
  const sorted = [...tickets].sort((a, b) => b.createdAt - a.createdAt);
  const statusLabel = {
    open: t("ui.supportTicketList.open"),
    in_review: t("ui.supportTicketList.inReview"),
    resolved: t("ui.supportTicketList.resolved"),
  } as const;
  const statusStyle = {
    open: "bg-pi-gold-100 text-pi-gold-700",
    in_review: "bg-pi-violet-700/10 text-pi-violet-700",
    resolved: "bg-secondary text-muted-foreground",
  } as const;
  const formatDateTime = (at: number) =>
    new Date(at).toLocaleString(formatLocale(locale), {
      dateStyle: "short",
      timeStyle: "short",
    });

  if (sorted.length === 0) {
    return (
      <p className="rounded-2xl border border-dashed border-border p-4 text-center text-xs text-muted-foreground">
        {emptyText ?? (t("ui.supportTicketList.youHaveNotSentAnyRequestsYet"))}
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
                <p className="text-xs text-muted-foreground">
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
              <span className="w-fit rounded-full bg-destructive/10 px-2 py-0.5 text-xs font-bold text-destructive">
                {t("ui.supportTicketList.urgent")}
              </span>
            )}
            {replies.map((reply) => (
              <p key={reply.id} className="rounded-xl bg-pi-violet-700/5 p-2 text-xs">
                <span className="font-semibold text-pi-violet-700">{t(reply.author)}:</span> {reply.text}
                <span className="block text-xs text-muted-foreground">
                  {formatDateTime(reply.at)}
                </span>
              </p>
            ))}
            {status !== "resolved" && replies.length === 0 && (
              <p className="text-xs text-muted-foreground">
                {t("ui.supportTicketList.waitingForSupport")}
              </p>
            )}
            {status === "resolved" && ticket.resolvedAt !== undefined && (
              <p className="text-xs text-muted-foreground">
                {t("ui.supportTicketList.resolvedOn")} {formatDateTime(ticket.resolvedAt)}
              </p>
            )}
          </li>
        );
      })}
    </ul>
  );
}
