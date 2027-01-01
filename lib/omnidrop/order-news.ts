import type { Order } from "@/lib/omnidrop/data";

/** What happened to an order stops being news. */
export const ORDER_NEWS_MS = 30 * 60_000;

/**
 * What a customer has to hear about an order: what the rider writes while it is on its way (also "at the door"), and a
 * cancellation by someone else. The same for the open page and for the locked phone (/api/device-alerts).
 */
export function orderNews(
  { id, status, events = [], chatMessages = [] }: Pick<Order, "id" | "status" | "events" | "chatMessages">,
  username: string | undefined,
): { id: string; kind: "message" | "cancelled" }[] {
  const isNews = ({ timestamp }: { timestamp: string }) => Date.parse(timestamp) >= Date.now() - ORDER_NEWS_MS;
  if (status === "cancelled") {
    const end = events.filter((event) => event.status === "cancelled").at(-1);
    const own = end?.actor === "customer" || end?.actor === `@${username}`;
    return end && !own && isNews(end) ? [{ id: `${id}:cancelled`, kind: "cancelled" }] : [];
  }
  if (status === "delivered") return [];
  return chatMessages
    .filter((message) => message.sender === "rider" && isNews(message))
    .map((message) => ({ id: `${id}:${message.id}`, kind: "message" }));
}
