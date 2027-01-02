import { getStore, type Order, type Store } from "@/lib/omnidrop/data";
import { sameName } from "@/lib/omnidrop/own-stores";

type Translate = (key: string, values?: Record<string, string | number>) => string;

/** Sentences this app and the server save with an order or a rider, and the text each one is shown with. */
const SAVED_SENTENCES: [pattern: RegExp, key: string, values: string[]][] = [
  [/Tiempo estimado de preparación: (\d+) min/, "notes.prepTime", ["minutes"]],
  [/Demora en cocina: \+(\d+) min\. Nuevo estimado: (\d+) min/, "notes.prepDelay", ["added", "minutes"]],
  [/Pase de prioridad aplicado\./, "notes.priorityPass", []],
  [/Envío gratis: la plataforma cubre la tarifa del Rider (π [\d.,]+) con su comisión (π [\d.,]+)\./, "notes.freeDelivery", ["fee", "commission"]],
  [/Pagado con Pi Testnet · pago (\S+)/, "notes.paidTestnet", ["payment"]],
  [/Reembolso pendiente: (π [\d.,]+) del pago Pi (\S+), se devuelve a mano desde la billetera de la app\./, "notes.refundByHand", ["amount", "payment"]],
  [/Reembolso pendiente de conciliación/, "notes.refundPending", []],
  [/Pickup verified( by the server)?\./, "notes.pickupVerified", []],
  [/Delivery verified (by the server )?with (the )?customer PIN\./, "notes.deliveryVerified", []],
  [/Delivered without PIN \(order created before delivery PINs\)\./, "notes.deliveredWithoutPin", []],
  [/Acceso del rider revocado por el Propietario/, "notes.accessRevoked", []],
  [/Pausa automática por (\d+) rechazos seguidos \(último: (.+?)\)\. Pausa de (\d+) min\./, "notes.autoPause", ["count", "order", "minutes"]],
];

/**
 * A saved note in the reader's language. Fixed reasons are saved as a key of the
 * texts; the sentences above, in Spanish; what a person typed stays as it is.
 */
export function savedNote(note: string, t: Translate): string {
  return SAVED_SENTENCES.reduce(
    (text, [pattern, key, names]) =>
      text.replace(pattern, (_, ...found: string[]) =>
        t(key, Object.fromEntries(names.map((name, index) => [name, found[index]])))),
    note.split(" · ").map((part) => t(part)).join(" · "),
  );
}

/** What the customer reads once it is cancelled: a Pi payment is returned by hand; only the simulated balance comes back by itself. */
export function cancelledNotice(order: Pick<Order, "id" | "payment">, t: Translate): string {
  return order.payment
    ? `${order.id} · ${t("status.cancelled")} · ${t("customer.orders.refundByHand")}`
    : t("ui.customerView.value1CancelledTestPiWasRefunded", { value1: order.id });
}

/** An order text a rider sees: the exact data, or what the server sends until it takes the order. */
export function orderText(value: string | undefined, t: Translate): string {
  return value?.startsWith("rider.hidden.") ? t(value) : value ?? "";
}

/** The store's line: translated while it is the original one, as written by the store afterwards. An own store that only wrote its category, with or without the accent, reads as the category. */
export function storeTagline(store: Pick<Store, "id" | "tagline" | "type">, t: Translate): string {
  if (store.type) {
    const type = t(`storeTypes.${store.type}`);
    return !store.tagline || sameName(store.tagline, type) ? type : store.tagline;
  }
  return store.tagline === getStore(store.id)?.tagline ? t(`customer.storeTaglines.${store.id}`) : store.tagline;
}

/** Who did it: "merchant", "customer" and "admin" are roles; the rest is a user or an id. */
export function actorName(actor: string, t: Translate): string {
  return /^(customer|merchant|rider|admin)$/.test(actor) ? t(`nav.${actor}`) : t(actor);
}
