import type { Order } from "./data";

export function deliveredBy(order: Order, riderId: string, allowUnassignedDemo = false) {
  if (order.status !== "delivered" || !order.claimed) return false;
  if (order.claimedByRiderId && order.riderId && order.claimedByRiderId !== order.riderId) return false;
  const owner = order.claimedByRiderId || order.riderId;
  return owner ? owner === riderId : allowUnassignedDemo;
}

function monday(at: number) {
  const date = new Date(at);
  date.setHours(0, 0, 0, 0);
  date.setDate(date.getDate() - ((date.getDay() + 6) % 7));
  return date.getTime();
}

type Session = { startedAt: number; endedAt: number; riderId?: string };

export function riderEarnings(
  orders: Order[], fee: (order: Order) => number, sessions: Session[], riderId: string, now: number,
) {
  const weekStart = monday(now);
  const activity = orders.map(order => {
    const event = order.events?.find(item => item.status === "delivered");
    const timestamp = order.deliveredAt ?? Date.parse(event?.timestamp ?? "");
    const at = Number.isFinite(timestamp) && timestamp <= now ? timestamp : null;
    const base = fee(order);
    const bonus = order.riderPerformanceBonusPi ?? 0;
    return { order, at, base, bonus, total: base + bonus };
  }).sort((a, b) => (b.at ?? 0) - (a.at ?? 0));

  const weeks = new Map<number, { start: number; count: number; earnings: number }>();
  const current = { start: weekStart, count: 0, earnings: 0 };
  weeks.set(weekStart, current);
  for (const delivery of activity) {
    // An undated legacy delivery belongs in Activity, never in a guessed week.
    if (delivery.at === null) continue;
    const start = monday(delivery.at);
    const week = weeks.get(start) ?? { start, count: 0, earnings: 0 };
    week.count++;
    week.earnings += delivery.total;
    weeks.set(start, week);
  }
  const closedWeeks = [...weeks.values()].filter(w => w !== current);
  let through = weekStart;
  let ms = 0;
  let incomplete = false;
  for (const session of [...sessions].sort((a, b) => a.startedAt - b.startedAt)) {
    const end = Math.min(now, session.endedAt);
    if (end <= weekStart || session.startedAt >= end) continue;
    if (!session.riderId) incomplete = true;
    if (session.riderId !== riderId) continue;
    const start = Math.max(through, session.startedAt);
    ms += Math.max(0, end - start);
    through = Math.max(through, end);
  }
  const weekHours = ms / 3_600_000;
  const perHour = weekHours && !incomplete ? current.earnings / weekHours : null;
  return { activity, current, closedWeeks, weekHours, incomplete, perHour };
}
