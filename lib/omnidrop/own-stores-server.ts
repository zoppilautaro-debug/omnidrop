import { randomBytes } from "node:crypto";
import { isRecord, isStaff, text, type Actor, type AdminClient, type JsonRecord } from "@/app/api/orders/shared";
import {
  STORE_LIMITS,
  cleanText,
  isOpenStatus,
  isOwnStoreId,
  isPublished,
  isStoreType,
  readOwnStore,
  type OwnStore,
  type OwnStoreStatus,
} from "@/lib/omnidrop/own-stores";
import { validSchedule } from "@/lib/omnidrop/store-availability";
import { isMainnetBlocked } from "@/lib/system-config";

/**
 * Own stores on the server, all in omnidrop_shared_state (no table of their own):
 * - "merchant_operations", section `ownStores`: what the customers may see of each store,
 *   its status, whose it is and where it signed up. No device writes it (/api/shared-state
 *   refuses the section) and nobody reads the last two.
 * - the same row, section `photos`: the version of each photo of a store or a product that the customers see
 *   (/api/stores/photo). It follows the same two rules.
 * - the sign-up of the merchant: the person, email, phone and what the team answered.
 * - "store_document:<uid>": the photo it sends as proof, for the Propietario only.
 */

const TABLE = "omnidrop_shared_state";
export const SHARED_KEY = "merchant_operations";
const DOCUMENT_PREFIX = "store_document:";
/** What the sign-ups may fill of the shared row, whose limit is 400,000 (/api/shared-state). */
export const OWN_STORES_MAX_CHARS = 300_000;
/** Room of each store in it: 80 products, 20 promotions and 20 ad requests fit. */
export const OWN_STORE_MAX_CHARS = 40_000;

/** The pilot and Mainnet share the database: each one has, shows and approves only its own. */
const ENV = isMainnetBlocked() ? "mainnet" : "testnet";
export const signupKey = (uid: string) =>
  `${ENV === "mainnet" ? "mainnet_application" : "operator_request"}:merchant:${uid}`;
export const documentKey = (uid: string) => DOCUMENT_PREFIX + uid;
export const newStoreId = () => `own-${randomBytes(6).toString("hex")}`;

type SavedStore = OwnStore & { owner: string };
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);

/** The own stores of this environment. A broken entry is left out: it never closes the others. */
export function savedStores(operations: JsonRecord): Map<string, SavedStore> {
  const entries = isRecord(operations.ownStores) ? Object.entries(operations.ownStores) : [];
  return new Map(
    entries.flatMap(([id, raw]): [string, SavedStore][] => {
      if (!isOwnStoreId(id) || !isRecord(raw) || raw.env !== ENV || typeof raw.owner !== "string") return [];
      const store = readOwnStore(raw);
      return store ? [[id, { ...store, owner: raw.owner }]] : [];
    }),
  );
}

/** The store an account changes: the one linked to its role or, while it is not approved, its own. */
export function operatedStore(actor: Actor, operations: JsonRecord): string | null {
  if (actor.kind !== "pi") return null;
  if (actor.role === "merchant") return actor.actorId;
  for (const [id, store] of savedStores(operations)) {
    if (store.owner === actor.uid && isOpenStatus(store.status)) return id;
  }
  return null;
}

/** What each one reads: the team, all; a merchant, also its own; the rest, the published ones. */
export function readableStores(actor: Actor, operations: JsonRecord): Record<string, OwnStore> {
  const team = actor.kind === "demo_sync" || isStaff(actor);
  return Object.fromEntries(
    [...savedStores(operations)].flatMap(([id, { owner, note, ...store }]): [string, OwnStore][] => {
      const whole = team || (actor.kind === "pi" && (actor.uid === owner || actor.actorId === id));
      return whole || isPublished(store) ? [[id, whole && note ? { ...store, note } : store]] : [];
    }),
  );
}

/**
 * Compare-and-set of one row, so two devices writing at the same moment never erase each
 * other. `change` gets what is saved and gives the new value, or null to leave it as it is.
 * False when it could not be read or written.
 */
export async function changeRow(
  client: AdminClient,
  label: string,
  key: string,
  change: (value: JsonRecord | null) => JsonRecord | null,
): Promise<boolean> {
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const { data, error } = await client.from(TABLE).select("value,updated_at").eq("key", key).maybeSingle();
    if (error) return false;
    const value = change(data && isRecord(data.value) ? data.value : null);
    if (!value) return true;
    const row = { value, updated_at: new Date().toISOString(), updated_by: label };
    const saved = data
      ? await client.from(TABLE).update(row).eq("key", key).eq("updated_at", data.updated_at).select("key").maybeSingle()
      : await client.from(TABLE).insert({ key, ...row }).select("key").maybeSingle();
    if (saved.data) return true;
    if (saved.error && saved.error.code !== "23505") return false;
  }
  return false;
}

/**
 * Writes one own store. `change` gets it as it is saved (null: there is none) and gives the new
 * one, or null to leave it. Answers how it is now. `max`: what a merchant may make the row grow to.
 */
export async function changeOwnStore(
  client: AdminClient,
  label: string,
  id: string,
  change: (store: SavedStore | null) => SavedStore | null,
  max = Infinity,
): Promise<SavedStore | "none" | "full" | "unavailable"> {
  let now: SavedStore | "none" | "full" = "none";
  const done = await changeRow(client, label, SHARED_KEY, (saved) => {
    const operations = saved ?? {};
    const before = savedStores(operations).get(id) ?? null;
    const store = change(before);
    now = store ?? before ?? "none";
    if (!store) return null;
    const ownStores = isRecord(operations.ownStores) ? operations.ownStores : {};
    const value = { ...operations, ownStores: { ...ownStores, [id]: { ...store, env: ENV } } };
    if (JSON.stringify(value).length <= max) return value;
    now = "full";
    return null;
  });
  return done ? now : "unavailable";
}

/** A store with what the team answers. */
export const answered = ({ note: _before, ...store }: SavedStore, status: OwnStoreStatus, note: string): SavedStore => ({
  ...store,
  status,
  ...(status === "approved" && { since: store.since ?? Date.now() }),
  ...(note && { note }),
});

/** A sign-up that has its own store: not an employee, nor one the team linked to a sample store. */
export function isOwnSignup(record: unknown): record is JsonRecord {
  if (!isRecord(record) || record.module !== "merchant" || record.level === "employee") return false;
  return record.actorId === undefined || record.actorId === null || isOwnStoreId(record.actorId);
}

/** The store as the sign-up describes it: in review, also if it was approved when there were no own stores. */
function firstVersion(record: JsonRecord): SavedStore {
  const said = typeof record.detail === "string" ? record.detail.slice(0, STORE_LIMITS.name) : "";
  return {
    owner: String(record.uid),
    status: record.status === "rejected" || record.status === "revoked" ? record.status : "pending",
    name: cleanText(said, 2, STORE_LIMITS.name) ?? `@${text(record.username) ?? ""}`,
    type: isStoreType(record.category) ? record.category : "other",
    address: cleanText(record.address, 0, STORE_LIMITS.address) ?? "",
    tagline: "",
    eta: "",
  };
}

/**
 * The own store of a sign-up, with the row of that sign-up. The ones sent before own stores
 * existed get theirs here, the first time they are opened or reviewed. "none": this account
 * did not sign up a store of its own.
 */
export async function ensureOwnStore(client: AdminClient, label: string, uid: string) {
  const key = signupKey(uid);
  const linked = await changeRow(client, label, key, (record) =>
    isOwnSignup(record) && !record.actorId ? { ...record, actorId: newStoreId() } : null,
  );
  if (!linked) return "unavailable";
  const { data, error } = await client.from(TABLE).select("value,updated_at").eq("key", key).maybeSingle();
  if (error) return "unavailable";
  const record: unknown = data?.value;
  if (!data || !isOwnSignup(record) || record.uid !== uid || !isOwnStoreId(record.actorId)) return "none";
  const store = await changeOwnStore(client, label, record.actorId, (before) => (before ? null : firstVersion(record)));
  return typeof store === "string" ? "unavailable" : { id: record.actorId, record, updatedAt: String(data.updated_at), store };
}

/** Changes the private part of a sign-up. */
export const changeSignup = (client: AdminClient, label: string, uid: string, change: (record: JsonRecord) => JsonRecord) =>
  changeRow(client, label, signupKey(uid), (record) => record && change(record));

/** The own store this account can open, with one short read: for GET /api/session. */
export async function openStoreId(client: AdminClient, uid: string): Promise<string | null> {
  const { data } = await client.from(TABLE).select("value").eq("key", signupKey(uid)).maybeSingle();
  const record: unknown = data?.value;
  return isOwnSignup(record) && isOpenStatus(record.status) ? text(record.actorId) : null;
}

/**
 * For /admin: all that each merchant loaded, read once. Null when it could not be read. The ones
 * nobody opened yet, from before own stores, are shown as they will be created.
 */
export async function readStoresForReview(client: AdminClient) {
  const shared = await client.from(TABLE).select("value").eq("key", SHARED_KEY).maybeSingle();
  const documents = await client.from(TABLE).select("key").like("key", `${DOCUMENT_PREFIX}%`).limit(1000);
  if (shared.error || documents.error) return null;
  const operations: JsonRecord = shared.data && isRecord(shared.data.value) ? shared.data.value : {};
  const stores = savedStores(operations);
  const removed = new Set(list(operations.removedProductIds));
  const schedules = isRecord(operations.storeSchedules) ? operations.storeSchedules : {};
  const photos = isRecord(operations.photos) ? operations.photos : {};
  const withDocument = new Set((documents.data ?? []).map((row) => row.key));
  return (record: JsonRecord) => {
    const id = text(record.actorId) ?? "";
    const { owner: _owner, ...store } = stores.get(id) ?? firstVersion(record);
    return {
      id,
      ...store,
      schedule: validSchedule(schedules[id]) ? schedules[id] : null,
      products: list(operations.customProducts).filter(
        (product) => isRecord(product) && product.storeId === id && !removed.has(product.id),
      ).length,
      document: withDocument.has(documentKey(String(record.uid))),
      photo: text(photos[id]),
    };
  };
}
