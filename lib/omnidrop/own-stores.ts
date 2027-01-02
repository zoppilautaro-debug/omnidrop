import { ACTIVE_CITY } from "@/lib/omnidrop/cities";
import { readCoveredPoint, STORES, type Coordinates, type Product, type Store } from "@/lib/omnidrop/data";

/**
 * Own stores: the ones merchants sign up, apart from the six sample stores of data.ts.
 * Each one is an entry of the section `ownStores` of "merchant_operations", which only
 * the server writes (own-stores-server.ts). Menu, stock, hours and promotions go in the
 * same sections as any other store, by its id. Rules only: the server and the app share them.
 */

/** What a store can sell (texts: storeTypes.<id>), its look and the tiles of the catalog it is found in. */
const TYPES = {
  pizzeria: { icon: "pizza", categories: ["bakery"] },
  rotisserie: { icon: "rotisserie", categories: ["bakery"] },
  burger: { icon: "burger", categories: ["bakery"] },
  kiosk: { icon: "kiosk", categories: ["drinks"] },
  supermarket: { icon: "market", categories: ["supermarket"] },
  greengrocer: { icon: "grocery", categories: ["greengrocer"] },
  bakery: { icon: "bread", categories: ["bakery"] },
  coffee: { icon: "coffee", categories: ["coffee"] },
  iceCream: { icon: "icecream", categories: ["iceCream"] },
  pharmacy: { icon: "pharmacy", categories: ["pharmacy"] },
  other: { icon: "other", categories: [] },
} as const satisfies Record<string, Pick<Store, "icon"> & { categories: readonly Store["categories"][number][] }>;

export type StoreType = keyof typeof TYPES;
export const STORE_TYPES = Object.keys(TYPES) as StoreType[];
export const isStoreType = (value: unknown): value is StoreType => STORE_TYPES.includes(value as StoreType);

/**
 * pending: in review. draft: given back to be corrected. approved: the customers see it.
 * rejected and revoked: closed; its owner cannot open it.
 */
const STATUSES = ["pending", "draft", "approved", "rejected", "revoked"] as const;
export type OwnStoreStatus = (typeof STATUSES)[number];
export const isOpenStatus = (status: unknown) => status === "pending" || status === "draft" || status === "approved";

export interface OwnStore {
  status: OwnStoreStatus;
  name: string;
  type: StoreType;
  address: string;
  /** Its door, marked on the map: the delivery is measured from here and the rider picks up here. */
  coordinates?: Coordinates;
  tagline: string;
  eta: string;
  /** When it was approved for the first time. */
  since?: number;
  /** Why it was given back or rejected. */
  note?: string;
}

/** Random and never taken from the Pi account: everybody reads the ids of the stores. */
export const isOwnStoreId = (id: unknown): id is string => typeof id === "string" && /^own-[a-z0-9]{8,32}$/.test(id);
/** A sample store or an own one, also when it is not loaded (yet, or any more) on this device. */
export const isStoreId = (id: string) => isOwnStoreId(id) || STORES.some((store) => store.id === id);

/** Where everybody sees the photo of a store or a product: its version comes in the section `photos`. */
export const photoUrl = (id: string, version: string) => `/api/stores/photo?id=${id}&v=${version}`;

/** One line of text without control characters, or null when it does not fit. */
export function cleanText(value: unknown, min: number, max: number): string | null {
  if (typeof value !== "string") return min === 0 && value === undefined ? "" : null;
  const text = value.replace(/[\p{Cc}\s]+/gu, " ").replace(/[\u202a-\u202e\u2066-\u2069]/g, "").trim();
  return text.length >= min && text.length <= max ? text : null;
}

export const STORE_LIMITS = { name: 80, address: 160, tagline: 80, eta: 30, note: 300, products: 80, promotions: 20 };

/** What the merchant fills in, or null when something does not fit. A point outside the area is as none. */
export function readProfile(raw: Record<string, unknown>) {
  const name = cleanText(raw.name, 2, STORE_LIMITS.name);
  const address = cleanText(raw.address, 0, STORE_LIMITS.address);
  const tagline = cleanText(raw.tagline, 0, STORE_LIMITS.tagline);
  const eta = cleanText(raw.eta, 0, STORE_LIMITS.eta);
  if (name === null || address === null || tagline === null || eta === null || !isStoreType(raw.type)) return null;
  const coordinates = readCoveredPoint(raw.coordinates);
  return { name, type: raw.type, address, ...(coordinates && { coordinates }), tagline, eta };
}

/** A saved entry, or null when it is not one: a broken store never takes the others with it. */
export function readOwnStore(raw: unknown): OwnStore | null {
  if (typeof raw !== "object" || raw === null) return null;
  const entry = raw as Record<string, unknown>;
  const profile = readProfile(entry);
  const status = STATUSES.find((item) => item === entry.status);
  const since = typeof entry.since === "number" && Number.isFinite(entry.since) ? entry.since : null;
  const note = cleanText(entry.note, 1, STORE_LIMITS.note);
  return profile && status ? { status, ...profile, ...(since && { since }), ...(note && { note }) } : null;
}

/** The same name, however its capitals and accents are written. */
export const sameName = (a: string, b: string) => a.localeCompare(b, "es", { sensitivity: "base" }) === 0;

/** The customers see it and can buy: approved, and with its door on the map. */
export const isPublished = (store: OwnStore) => store.status === "approved" && store.coordinates !== undefined;

/** As the rest of the app knows a store. Without its door on the map yet, the center of the city. */
export function toStore(id: string, { name, type, address, coordinates, tagline, eta }: OwnStore): Store {
  const { icon, categories } = TYPES[type];
  return {
    id, name, type, category: type, tagline, eta, icon, categories: [...categories], address,
    coordinates: coordinates ?? ACTIVE_CITY.center,
  };
}

/**
 * A product a merchant sends, as every device reads it (same fields and order), or null:
 * a wrong one would make the phones refuse the whole menu of all the stores.
 */
export function readProduct(raw: unknown, storeId: string): Product | null {
  if (typeof raw !== "object" || raw === null) return null;
  const { id, name: rawName, unit: rawUnit, price } = raw as Record<string, unknown>;
  const name = cleanText(rawName, 1, 80);
  const unit = cleanText(rawUnit, 1, 30);
  if (typeof id !== "string" || !/^custom-[A-Za-z0-9-]{1,60}$/.test(id) || !name || !unit) return null;
  return typeof price === "number" && price > 0 && price <= 1_000_000 ? { id, storeId, name, unit, price } : null;
}
