import type { StoreType } from "@/lib/omnidrop/own-stores";
import type { Slot } from "@/lib/omnidrop/store-availability";
import {
  ACTIVE_CITY,
  PILOT_CITY,
  moveFromPilot,
  nearestPilotZoneIndex,
} from "@/lib/omnidrop/cities";

export type OrderStatus =
  | "new"
  | "preparing"
  | "ready"
  | "delivered"
  | "cancelled";

export type StoreIcon =
  | "grocery"
  | "pharmacy"
  | "bakery"
  | "pet"
  | "gadget"
  | "icecream"
  // Only the own stores of the merchants (lib/omnidrop/own-stores.ts).
  | "pizza"
  | "burger"
  | "rotisserie"
  | "bread"
  | "coffee"
  | "kiosk"
  | "market"
  | "other";

/**
 * Rubros a store can belong to (multi-rubro): the same store is reachable from
 * several Customer categories without duplicating it.
 */
export type StoreCategoryId =
  | "supermarket"
  | "greengrocer"
  | "coffee"
  | "bakery"
  | "iceCream"
  | "drinks"
  | "pharmacy"
  | "pet"
  | "gadget";

export interface OrderEvent {
  status: string;
  actor: string;
  timestamp: string;
  note?: string;
}

export interface Coordinates {
  latitude: number;
  longitude: number;
}

export interface Store {
  id: string;
  name: string;
  /** What it sells, only in the own store of a merchant (lib/omnidrop/own-stores.ts). */
  type?: StoreType;
  category: string;
  tagline: string;
  eta: string;
  icon: StoreIcon;
  /** Every rubro the store sells in (multi-rubro categories and search). */
  categories: StoreCategoryId[];
  address: string;
  coordinates: Coordinates;
  /** Only after a real identity check. OmniDrop does none, so no store or rider carries the badge. */
  kycVerified?: boolean;
}

export interface DemoRider {
  id: string;
  name: string;
  kycVerified?: boolean;
}

export interface Product {
  id: string;
  storeId: string;
  name: string;
  unit: string;
  price: number;
}

/** A rider who was assigned to an order and released it before pickup. */
export interface RiderAssignmentRecord {
  riderId: string;
  claimedAt?: number;
  releasedAt: number;
  reason: string;
}

export interface Order {
  id: string;
  storeId: string;
  customer: string;
  address: string;
  /** Optional customer phone for the rider's call button. Nothing collects it yet. */
  customerPhone?: string;
  // Compact "productId:qty:price;productId:qty:price" so saved data stays shallow.
  items: string;
  total: number;
  status: OrderStatus;
  claimed: boolean;
  riderId?: string;
  pickedUp?: boolean;
  claimedAt?: number;
  deliveredAt?: number;
  riderPerformanceBonusPi?: number;
  delayed?: boolean;
  mine: boolean;
  createdAt: number;
  isCourier?: boolean;
  pickupAddress?: string;
  description?: string;
  promoDiscountPi?: number;
  promoLabel?: string;
  freeDelivery?: boolean;
  events?: OrderEvent[];
  riderPriorityPassApplied?: boolean;
  pickupCoordinates?: Coordinates;
  deliveryCoordinates?: Coordinates;
  distanceKm?: number;
  platformCommissionPercent?: number;
  platformCommissionPi?: number;
  riderFeePi?: number;
  piExchangeRate?: number;
  pi_rate_locked?: number;
  pickupPin?: string;
  pickupQrToken?: string;
  /** 4-digit code the customer gives the rider at the door. Demo data, not real security. */
  deliveryPin?: string;
  /** Rider currently assigned. Cleared on release; past riders live in previousRiderAssignments. */
  claimedByRiderId?: string;
  previousRiderAssignments?: RiderAssignmentRecord[];
  /** Preparation estimate chosen by the store when accepting (minutes). */
  prepTimeMinutes?: number;
  /** Kitchen delay reported by the store while preparing, added to the estimate. */
  prepDelayMinutes?: number;
  /** Rider–customer chat during delivery, oldest first. Demo data in the order. */
  chatMessages?: OrderChatMessage[];
  split_merchant_pi?: number;
  split_rider_pi?: number;
  split_admin_pi?: number;
  /** Bloque 6B: real Pi payment (Testnet) that paid this order. Written by the server only. */
  payment?: OrderPayment;
  /** Bloque 6B: a paid order cancelled before pickup is refunded by hand from the app wallet. */
  paymentRefund?: "pending_manual";
}

/**
 * Bloque 6B: a real Pi payment (user → app wallet, Pi Testnet). amountPi is
 * the whole payment (one per cart, which may hold several orders). The store
 * and rider shares stay informative: no settlement, no escrow.
 */
export interface OrderPayment {
  paymentId: string;
  txid: string;
  amountPi: number;
  network?: string;
}

export interface OrderLine {
  productId: string;
  name: string;
  unit: string;
  qty: number;
  price: number;
}

export const DELIVERY_FEE = 0.5;
export const DEMO_DISTANCE_KM = 1;
export const STARTING_BALANCE = 40;
export const TOP_UP_AMOUNT = 25;

/** Demo stores as authored in the pilot city (Mar del Plata). */
const PILOT_STORES: Store[] = [
  {
    id: "greenleaf",
    name: "Greenleaf Grocers",
    category: "Groceries",
    tagline: "Fresh produce and pantry staples",
    eta: "15-25 min",
    icon: "grocery",
    categories: ["supermarket", "greengrocer", "drinks"],
    address: "Güemes, Mar del Plata, Argentina",
    coordinates: { latitude: -38.0152, longitude: -57.5418 },
  },
  {
    id: "cornerrx",
    name: "Corner Pharmacy",
    category: "Pharmacy",
    tagline: "Health, wellness and first aid",
    eta: "20-30 min",
    icon: "pharmacy",
    categories: ["pharmacy"],
    address: "Centro, Mar del Plata, Argentina",
    coordinates: { latitude: -37.9998, longitude: -57.5455 },
  },
  {
    id: "risebake",
    name: "Rise & Roast Bakery",
    category: "Bakery and cafe",
    tagline: "Warm bread, pastries and coffee",
    eta: "10-20 min",
    icon: "bakery",
    categories: ["bakery", "coffee", "drinks"],
    address: "Playa Grande, Mar del Plata, Argentina",
    coordinates: { latitude: -38.0256, longitude: -57.5314 },
  },
  {
    id: "pawsome",
    name: "Pawsome Pet Supply",
    category: "Pet care",
    tagline: "Food, treats and toys for pets",
    eta: "25-35 min",
    icon: "pet",
    categories: ["pet"],
    address: "Constitución, Mar del Plata, Argentina",
    coordinates: { latitude: -37.9622, longitude: -57.5485 },
  },
  {
    id: "sparkgear",
    name: "Spark Gear",
    category: "Electronics",
    tagline: "Chargers, cables and small gadgets",
    eta: "20-30 min",
    icon: "gadget",
    categories: ["gadget"],
    address: "Puerto, Mar del Plata, Argentina",
    coordinates: { latitude: -38.047, longitude: -57.535 },
  },
  {
    id: "polarscoop",
    name: "Polar Scoop Gelato",
    category: "Ice cream",
    tagline: "Artisan gelato, sorbets and cones",
    eta: "15-25 min",
    icon: "icecream",
    categories: ["iceCream", "coffee", "drinks"],
    // Street test: corner of Estrada and Joaquín V. González (OSM node 1185473143).
    address: "Av. Estrada y Joaquín V. González (El Grosellar), Mar del Plata",
    coordinates: { latitude: -37.9499443, longitude: -57.5579401 },
  },
];

/**
 * Standard hours of the pilot stores (Buenos Aires time, Monday first), inside
 * the riders' shifts (8:00 to 0:30). They apply until the store saves its own.
 */
const everyDay = (start: string, end: string): Slot[][] => Array.from({ length: 7 }, () => [{ start, end }]);
const shortSunday = (start: string, end: string, sundayEnd: string): Slot[][] =>
  everyDay(start, end).map((slots, day) => (day === 6 ? [{ start, end: sundayEnd }] : slots));
export const PILOT_STORE_HOURS: Record<string, Slot[][]> = {
  greenleaf: shortSunday("08:30", "21:00", "14:00"),
  cornerrx: everyDay("08:00", "22:00"),
  risebake: everyDay("08:00", "20:30"),
  pawsome: shortSunday("09:30", "20:00", "13:30"),
  sparkgear: shortSunday("10:00", "20:00", "14:00"),
  polarscoop: everyDay("12:00", "00:15"),
};

/**
 * Demo stores for the active city: same chains, moved to the equivalent
 * neighborhood (lib/omnidrop/cities.ts). Mar del Plata keeps the originals.
 */
export const STORES: Store[] = PILOT_STORES.map((store) =>
  ACTIVE_CITY.id === PILOT_CITY.id
    ? store
    : {
        ...store,
        coordinates: moveFromPilot(store.coordinates),
        address: `${ACTIVE_CITY.zones[nearestPilotZoneIndex(store.coordinates)].name}, ${ACTIVE_CITY.name}, ${ACTIVE_CITY.country}`,
      },
);

/** True when the store sells in that rubro (multi-rubro). */
export function storeHasCategory(store: Pick<Store, "categories">, category: StoreCategoryId): boolean {
  return store.categories.includes(category);
}

/**
 * Two demo promotions already agreed with the stores and approved by Admin,
 * so the Customer carousel is alive from the first visit. They use the real
 * promotion structure (contexts/merchant-operations-context.tsx): the percent
 * applies to the subtotal of that store at checkout, so titles name the store
 * and not a single product. Admin can still reject them; that choice is kept.
 */
export const DEMO_PROMOTIONS: readonly {
  id: string;
  storeId: string;
  /** Key of the texts. */
  title: string;
  kind: "discount";
  discountPercent: number;
}[] = [
  {
    id: "demo-promo-merienda",
    storeId: "risebake",
    title: "customer.promotions.demoPromotions.merienda",
    kind: "discount",
    discountPercent: 30,
  },
  {
    id: "demo-promo-gelato",
    storeId: "polarscoop",
    title: "customer.promotions.demoPromotions.gelato",
    kind: "discount",
    discountPercent: 25,
  },
];

/**
 * Four delivery zones of the active city used by scheduled rider shifts. The
 * ids are internal and stable (bookings keep working); names and centers come
 * from the active city, in the same order.
 */
export type RiderZoneId = "centro" | "guemes" | "playa_grande" | "constitucion";

const RIDER_ZONE_IDS: RiderZoneId[] = ["centro", "guemes", "playa_grande", "constitucion"];

export const RIDER_ZONES: { id: RiderZoneId; name: string }[] = RIDER_ZONE_IDS.map(
  (id, index) => ({ id, name: ACTIVE_CITY.zones[index].name }),
);

/** Approximate center of each zone in the active city. */
export const RIDER_ZONE_CENTERS: Record<RiderZoneId, Coordinates> = {
  centro: ACTIVE_CITY.zones[0].center,
  guemes: ACTIVE_CITY.zones[1].center,
  playa_grande: ACTIVE_CITY.zones[2].center,
  constitucion: ACTIVE_CITY.zones[3].center,
};

export const DEFAULT_RIDER_ZONE: RiderZoneId = "centro";

export function getRiderZoneName(id: RiderZoneId): string {
  return RIDER_ZONES.find((zone) => zone.id === id)?.name ?? id;
}

/** Daily shift bands offered to riders. Adjacent bands share a 30-minute handoff. */
export type ShiftBandId = "morning" | "midday" | "afternoon" | "night";

export const SHIFT_BANDS: {
  id: ShiftBandId;
  startTime: string;
  durationHours: 4.5;
}[] = [
  { id: "morning", startTime: "08:00", durationHours: 4.5 },
  { id: "midday", startTime: "12:00", durationHours: 4.5 },
  { id: "afternoon", startTime: "16:00", durationHours: 4.5 },
  { id: "night", startTime: "20:00", durationHours: 4.5 },
];

type BandReservation = { dayOfWeek: number; band: ShiftBandId };

/** The handoff belongs to both bands. Only repeating a band (even across zones) conflicts. */
export function hasBandBooking(bookings: readonly BandReservation[], dayOfWeek: number, band: ShiftBandId) {
  return bookings.some((item) => item.dayOfWeek === dayOfWeek && item.band === band);
}

function shiftMinutes(startTime: string) {
  const [hour, minute] = startTime.split(":").map(Number);
  return hour * 60 + minute;
}

export function formatShiftRange(startTime: string, durationHours: number) {
  const end = (shiftMinutes(startTime) + Math.round(durationHours * 60)) % 1440;
  const hh = String(Math.floor(end / 60)).padStart(2, "0");
  const mm = String(end % 60).padStart(2, "0");
  return `${startTime} – ${hh}:${mm}`;
}

/** F6.2 applies at the final booked handoff. Keep the original day even after midnight. */
export function bookedShiftEnd(bookings: readonly BandReservation[], first: BandReservation, startsAt: number) {
  const index = SHIFT_BANDS.findIndex(({ id }) => id === first.band);
  const start = shiftMinutes(SHIFT_BANDS[index].startTime);
  let end = start + SHIFT_BANDS[index].durationHours * 60;
  for (const next of SHIFT_BANDS.slice(index + 1)) {
    const nextStart = shiftMinutes(next.startTime);
    if (nextStart > end || !hasBandBooking(bookings, first.dayOfWeek, next.id)) break;
    end = nextStart + next.durationHours * 60;
  }
  return startsAt + (end - start) * 60_000;
}

/** Week shown Monday first. Values are JavaScript day numbers (0 = Sunday). */
export const SHIFT_WEEK_DAYS: { dayOfWeek: number }[] = [1, 2, 3, 4, 5, 6, 0].map((dayOfWeek) => ({ dayOfWeek }));

export type ShiftDemandLevel = "high" | "medium" | "low";

export function getShiftSlotId(
  dayOfWeek: number,
  band: ShiftBandId,
  zone: RiderZoneId,
): string {
  return `${dayOfWeek}-${band}-${zone}`;
}

/**
 * Base demand level per day and band. DEMO ESTIMATE, not measured data:
 * weekend nights are busiest, Monday–Thursday early mornings the quietest.
 * Admin will be able to adjust capacities in a later block.
 */
export function getShiftDemandLevel(
  dayOfWeek: number,
  band: ShiftBandId,
): ShiftDemandLevel {
  const weekend = dayOfWeek === 5 || dayOfWeek === 6 || dayOfWeek === 0;
  if (weekend && band === "night") return "high";
  if (!weekend && band === "morning" && dayOfWeek !== 0) return "low";
  return "medium";
}

/**
 * Base number of rider slots for one day, band and zone (0 = not offered).
 * DEMO ESTIMATE: weekend nights 5–6 per zone, weekday midday/afternoon 2–3,
 * Monday–Thursday mornings 1 slot, in Centro only.
 */
export function getBaseShiftCapacity(
  dayOfWeek: number,
  band: ShiftBandId,
  zone: RiderZoneId,
): number {
  const level = getShiftDemandLevel(dayOfWeek, band);
  const central = zone === "centro";
  if (level === "high") return central ? 6 : 5;
  if (level === "low") return central ? 1 : 0;
  const weekend = dayOfWeek === 5 || dayOfWeek === 6 || dayOfWeek === 0;
  if (band === "morning") return central ? 2 : 1;
  if (weekend) return central ? 4 : 3;
  return central ? 3 : 2;
}

/** Rider accounts of the pilot: /admin links one Pi account to each. The server accepts only these. */
export const RIDER_SLOTS = 20;
/** The demo shows the first ones; the rest appear once somebody uses them. */
export const DEMO_RIDER_PROFILES = 2;
export const DEMO_RIDERS: DemoRider[] = Array.from({ length: RIDER_SLOTS }, (_, index) => ({
  id: `rider-demo-${String(index + 1).padStart(3, "0")}`,
  name: `Rider Demo ${String(index + 1).padStart(2, "0")}`,
}));

export const PRODUCTS: Product[] = [
  { id: "gl-1", storeId: "greenleaf", name: "Organic bananas", unit: "1 kg", price: 1.2 },
  { id: "gl-2", storeId: "greenleaf", name: "Whole milk", unit: "1 L", price: 1.1 },
  { id: "gl-3", storeId: "greenleaf", name: "Free-range eggs", unit: "12 pack", price: 3.4 },
  { id: "gl-4", storeId: "greenleaf", name: "Sourdough loaf", unit: "500 g", price: 2.8 },
  { id: "gl-5", storeId: "greenleaf", name: "Baby spinach", unit: "250 g", price: 1.9 },

  { id: "rx-1", storeId: "cornerrx", name: "Pain relief tablets", unit: "16 pack", price: 2.5 },
  { id: "rx-2", storeId: "cornerrx", name: "Vitamin C", unit: "30 tablets", price: 4.2 },
  { id: "rx-3", storeId: "cornerrx", name: "Adhesive bandages", unit: "40 pack", price: 1.6 },
  { id: "rx-4", storeId: "cornerrx", name: "Hand sanitizer", unit: "250 ml", price: 2.1 },
  { id: "rx-5", storeId: "cornerrx", name: "Cough syrup", unit: "150 ml", price: 3.9 },

  { id: "rb-1", storeId: "risebake", name: "Butter croissant", unit: "each", price: 1.5 },
  { id: "rb-2", storeId: "risebake", name: "Flat white", unit: "regular", price: 2.2 },
  { id: "rb-3", storeId: "risebake", name: "Cinnamon roll", unit: "each", price: 2.4 },
  { id: "rb-4", storeId: "risebake", name: "Blueberry muffin", unit: "each", price: 1.9 },
  { id: "rb-5", storeId: "risebake", name: "Cold brew", unit: "350 ml", price: 2.8 },

  { id: "pp-1", storeId: "pawsome", name: "Dry dog food", unit: "2 kg", price: 9.5 },
  { id: "pp-2", storeId: "pawsome", name: "Cat treats", unit: "100 g", price: 2.3 },
  { id: "pp-3", storeId: "pawsome", name: "Rope chew toy", unit: "each", price: 3.1 },
  { id: "pp-4", storeId: "pawsome", name: "Clumping cat litter", unit: "5 L", price: 6.4 },

  { id: "sg-1", storeId: "sparkgear", name: "USB-C cable", unit: "1 m", price: 4.5 },
  { id: "sg-2", storeId: "sparkgear", name: "Wall charger", unit: "20 W", price: 8.9 },
  { id: "sg-3", storeId: "sparkgear", name: "Earbuds", unit: "wired", price: 6.8 },
  { id: "sg-4", storeId: "sparkgear", name: "AA batteries", unit: "8 pack", price: 3.6 },
  { id: "ic-1", storeId: "polarscoop", name: "Dulce de leche gelato", unit: "1/4 kg", price: 3.2 },
  { id: "ic-2", storeId: "polarscoop", name: "Strawberry sorbet", unit: "1/4 kg", price: 3 },
  { id: "ic-3", storeId: "polarscoop", name: "Chocolate cone", unit: "each", price: 1.8 },
  { id: "ic-4", storeId: "polarscoop", name: "Family tub", unit: "1 kg", price: 9.5 },
  { id: "ic-5", storeId: "polarscoop", name: "Affogato", unit: "regular", price: 2.6 },
];

/** Demo delivery points as authored in Mar del Plata. */
const PILOT_DELIVERY_POINTS: Coordinates[] = [
  { latitude: -38.0055, longitude: -57.5426 },
  { latitude: -38.0159, longitude: -57.5412 },
  { latitude: -38.0264, longitude: -57.5308 },
  { latitude: -37.9631, longitude: -57.549 },
  { latitude: -38.0463, longitude: -57.5346 },
  { latitude: -38.0092, longitude: -57.5439 },
  { latitude: -38.0192, longitude: -57.5357 },
  { latitude: -37.9969, longitude: -57.5482 },
];

/** The same points moved to the active city. */
const DEMO_DELIVERY_POINTS: Coordinates[] = PILOT_DELIVERY_POINTS.map((point) =>
  moveFromPilot(point),
);

export function getDemoDeliveryCoordinates(seed: number): Coordinates {
  const index = Math.abs(Math.trunc(seed)) % DEMO_DELIVERY_POINTS.length;
  return DEMO_DELIVERY_POINTS[index];
}

function getDemoCoordinatesForAddress(
  address: string,
  seed: number,
): Coordinates {
  const normalizedAddress = address
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();

  const normalize = (text: string) =>
    text.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

  // A zone name of the active city in the address places it in that zone.
  for (const zone of ACTIVE_CITY.zones) {
    if (normalizedAddress.includes(normalize(zone.name))) return zone.center;
  }
  if (ACTIVE_CITY.id === PILOT_CITY.id && normalizedAddress.includes("puerto")) {
    return { latitude: -38.047, longitude: -57.535 };
  }

  return getDemoDeliveryCoordinates(seed);
}

const PRODUCT_INDEX = new Map(PRODUCTS.map((p) => [p.id, p]));
const STORE_INDEX = new Map(STORES.map((s) => [s.id, s]));

export function getProduct(
  id: string,
  products: readonly Product[] = PRODUCTS,
): Product | undefined {
  return products === PRODUCTS
    ? PRODUCT_INDEX.get(id)
    : products.find((product) => product.id === id);
}

/**
 * The own stores this device knows, so every screen finds any store by its id.
 * MerchantOperationsProvider keeps them. Never on the server, where all the
 * accounts share the memory: there it reads them from the database.
 */
let ownStores: ReadonlyMap<string, Store> = new Map();
export function setOwnStores(stores: readonly Store[]): void {
  if (typeof window !== "undefined") ownStores = new Map(stores.map((store) => [store.id, store]));
}

export function getStore(id: string): Store | undefined {
  return STORE_INDEX.get(id) ?? ownStores.get(id);
}

/**
 * Demo-only rider position (there is no shared live location): at the pickup
 * point until pickup, then almost at the customer's door so the delivery PIN
 * can be used right away in demos.
 */
/** Preparation times a store can pick when accepting an order. */
export const PREP_TIME_OPTIONS = [2, 5, 15, 20, 25, 40] as const;
export const DEFAULT_PREP_TIME_MINUTES = 20;

/** Each "kitchen delay" report adds this much. */
export const PREP_DELAY_STEP_MINUTES = 10;
export const MAX_PREP_DELAY_MINUTES = 60;
/** Order event status of a kitchen delay report. */
export const PREP_DELAY_EVENT_STATUS = "prep_delay";

export function isPrepTimeOption(value: unknown): value is (typeof PREP_TIME_OPTIONS)[number] {
  return PREP_TIME_OPTIONS.some((option) => option === value);
}

export interface PrepEstimate {
  baseMinutes: number;
  delayMinutes: number;
  totalMinutes: number;
  /** When preparation began (the store accepted). */
  startedAt: number;
  /** Expected time the order is ready for pickup. */
  readyAt: number;
}

/** Current preparation estimate, or null when the store set none. */
export function getPrepEstimate(order: Order): PrepEstimate | null {
  if (typeof order.prepTimeMinutes !== "number") return null;
  const acceptEvent = [...(order.events ?? [])]
    .reverse()
    .find((event) => event.status === "preparing");
  const acceptedAt = acceptEvent ? Date.parse(acceptEvent.timestamp) : Number.NaN;
  const startedAt = Number.isFinite(acceptedAt) ? acceptedAt : order.createdAt;
  const delayMinutes = order.prepDelayMinutes ?? 0;
  const totalMinutes = order.prepTimeMinutes + delayMinutes;
  return {
    baseMinutes: order.prepTimeMinutes,
    delayMinutes,
    totalMinutes,
    startedAt,
    readyAt: startedAt + totalMinutes * 60_000,
  };
}

/** Shortest distance charged and used for estimates, even next door. */
export const MIN_DELIVERY_DISTANCE_KM = 0.5;

/**
 * Straight-line distance between two points (haversine), rounded to 0.1 km,
 * never below MIN_DELIVERY_DISTANCE_KM. Demo estimate: no street routing.
 */
export function distanceBetweenKm(from: Coordinates, to: Coordinates): number {
  const toRad = (degrees: number) => (degrees * Math.PI) / 180;
  const dLat = toRad(to.latitude - from.latitude);
  const dLon = toRad(to.longitude - from.longitude);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(from.latitude)) * Math.cos(toRad(to.latitude)) * Math.sin(dLon / 2) ** 2;
  const km = 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.max(MIN_DELIVERY_DISTANCE_KM, Math.round(km * 10) / 10);
}

/**
 * A point sent by a device, or null unless it is a real position inside the
 * active city's coverage. Same rule on the map of the customer and on the server.
 */
export function readCoveredPoint(value: unknown): Coordinates | null {
  if (typeof value !== "object" || value === null) return null;
  const { latitude, longitude } = value as Record<string, unknown>;
  if (typeof latitude !== "number" || typeof longitude !== "number") return null;
  if (!(Math.abs(latitude) <= 90 && Math.abs(longitude) <= 180)) return null;
  const point = { latitude, longitude };
  return distanceBetweenKm(ACTIVE_CITY.center, point) <= ACTIVE_CITY.maxRadiusKm ? point : null;
}

/**
 * Order id unique across devices: the time plus a suffix. The orders of one
 * paid cart use their index; a mandado uses random digits, so two accounts
 * asking in the same millisecond do not share it.
 */
export function uniqueOrderId(suffix: number | string, now = Date.now()): string {
  return `OD-${String(now % 1_000_000_000).padStart(9, "0")}${suffix}`;
}

/** Id of a new mandado. */
export function createErrandId(now?: number): string {
  const random = crypto.getRandomValues(new Uint32Array(1))[0] % 1000;
  return uniqueOrderId(String(random).padStart(3, "0"), now);
}

/**
 * Demo point of the city's demo address, by its zone. Real addresses never go
 * through here: the customer confirms their point on the map.
 */
export function getDeliveryCoordinatesForAddress(address: string): Coordinates {
  let seed = 0;
  for (const char of address.trim().toLowerCase()) {
    seed = (seed * 31 + char.charCodeAt(0)) % 100_000;
  }
  return getDemoCoordinatesForAddress(address, seed);
}

export type DeliveryVehicle = "bike" | "motorcycle" | "car";
/** Average city speed used for travel estimates. */
export const VEHICLE_SPEED_KMH: Record<DeliveryVehicle, number> = {
  bike: 12,
  motorcycle: 25,
  car: 20,
};
/** Margin for the rider to pick the order up at the store. */
export const PICKUP_MARGIN_MINUTES = 3;

export interface DeliveryEstimate {
  distanceKm: number;
  vehicle: DeliveryVehicle;
  prepMinutes: number;
  travelMinutes: number;
  pickupMinutes: number;
  totalMinutes: number;
}

/**
 * Total delivery estimate: preparation + travel by vehicle + pickup margin.
 * For an order it uses the store's chosen time (plus delay) and the saved
 * distance; for a store, the default preparation and the distance to the
 * confirmed delivery point. Without a vehicle, a bike (the slowest) is assumed.
 */
export function getDeliveryEstimate(
  source: Order | Pick<Store, "coordinates">,
  vehicle: DeliveryVehicle = "bike",
  deliveryPoint?: Coordinates,
): DeliveryEstimate {
  let distanceKm: number;
  let prepMinutes: number;
  if ("items" in source) {
    const pickup = source.pickupCoordinates ?? getStore(source.storeId)?.coordinates;
    distanceKm =
      source.distanceKm ??
      (pickup && source.deliveryCoordinates
        ? distanceBetweenKm(pickup, source.deliveryCoordinates)
        : DEMO_DISTANCE_KM);
    // Mandados (courier errands) have no kitchen: pickup + travel only.
    prepMinutes = source.isCourier
      ? 0
      : typeof source.prepTimeMinutes === "number"
        ? source.prepTimeMinutes + (source.prepDelayMinutes ?? 0)
        : DEFAULT_PREP_TIME_MINUTES;
  } else {
    distanceKm = deliveryPoint ? distanceBetweenKm(source.coordinates, deliveryPoint) : DEMO_DISTANCE_KM;
    prepMinutes = DEFAULT_PREP_TIME_MINUTES;
  }
  const travelMinutes = Math.max(1, Math.ceil((distanceKm / VEHICLE_SPEED_KMH[vehicle]) * 60));
  return {
    distanceKm,
    vehicle,
    prepMinutes,
    travelMinutes,
    pickupMinutes: PICKUP_MARGIN_MINUTES,
    totalMinutes: prepMinutes + travelMinutes + PICKUP_MARGIN_MINUTES,
  };
}

/** Extra minutes over the promise before an order counts as late. */
export const ON_TIME_MARGIN_MINUTES = 5;

/**
 * When the delivery clock starts: the store's acceptance (preparation start),
 * or the order's creation when it was not accepted yet (Mandados start ready).
 */
export function getPromiseStartAt(order: Order): number {
  return getPrepEstimate(order)?.startedAt ?? order.createdAt;
}

/** Estimated arrival time: clock start + total estimate with that vehicle. */
export function getEstimatedArrivalAt(order: Order, vehicle?: DeliveryVehicle): number {
  return getPromiseStartAt(order) + getDeliveryEstimate(order, vehicle).totalMinutes * 60_000;
}

/**
 * Single clock for the on-time reward and the store's "delayed" counter: the
 * promise the customer saw (bike, the slowest, and the preparation the store
 * chose, without later kitchen delays) plus ON_TIME_MARGIN_MINUTES.
 */
export function getOnTimeDeadline(order: Order): number {
  const estimate = getDeliveryEstimate(order, "bike");
  const promisedMinutes = estimate.totalMinutes - (order.isCourier ? 0 : order.prepDelayMinutes ?? 0);
  return getPromiseStartAt(order) + (promisedMinutes + ON_TIME_MARGIN_MINUTES) * 60_000;
}

/** When the last event of this kind happened, or null. */
function lastEventAt(order: Order, status: string): number | null {
  const at = Date.parse(order.events?.filter((event) => event.status === status).at(-1)?.timestamp ?? "");
  return Number.isFinite(at) ? at : null;
}

/**
 * Arrival time the customer follows: the promised one or, once it cannot be
 * met any more, the earliest with what is still missing. Never a past time.
 */
export function getLiveArrival(
  order: Order,
  vehicle: DeliveryVehicle | undefined,
  now: number,
): { at: number; late: boolean } {
  const promised = getEstimatedArrivalAt(order, vehicle);
  const { travelMinutes, pickupMinutes, totalMinutes } = getDeliveryEstimate(order, vehicle);
  const missing =
    order.status === "new"
      ? totalMinutes
      : order.status === "ready" && order.claimed
        ? travelMinutes
        : travelMinutes + pickupMinutes;
  const earliest = order.pickedUp
    ? Math.max(now, (lastEventAt(order, "picked_up") ?? now) + travelMinutes * 60_000)
    : now + missing * 60_000;
  const at = Math.max(promised, earliest);
  return { at, late: at > promised + ON_TIME_MARGIN_MINUTES * 60_000 };
}

/**
 * A rider takes an order from the moment the store accepts it, to travel while it is prepared,
 * and may leave it until the pickup. The pickup itself (PIN or QR) needs the order ready.
 */
export const CLAIMABLE_STATUSES: readonly string[] = ["preparing", "ready"];
/** Orders a rider may hold at the same time (checked by the server too). */
export const MAX_OPEN_ORDERS_PER_RIDER = 3;

/** When the rider's delivery time starts: at the claim or, if it was still being prepared, once it is ready. */
export function getRiderStartAt(order: Order): number | null {
  if (typeof order.claimedAt !== "number" || !Number.isFinite(order.claimedAt)) return null;
  return Math.max(order.claimedAt, lastEventAt(order, "ready") ?? 0);
}

/** Added once per claim by the rider's phone when it reaches the pickup point. */
export const RIDER_AT_STORE_EVENT_STATUS = "rider_at_store";

/** The rider who holds the order is already waiting for it at the store. */
export function isRiderAtStore(order: Order): boolean {
  if (order.status !== "ready" || !order.claimed || order.pickedUp) return false;
  const steps = (order.events ?? []).map((event) => event.status);
  return steps.lastIndexOf(RIDER_AT_STORE_EVENT_STATUS) > steps.lastIndexOf("claimed");
}

/** The customer's four stages: 0 the store (and finding a rider), 1 the pickup, 2 on the way, 3 delivered. */
export function getTrackingStage(order: Order): 0 | 1 | 2 | 3 {
  if (order.status === "delivered") return 3;
  if (order.status !== "ready" || !order.claimed) return 0;
  return order.pickedUp ? 2 : 1;
}

export type OrderChatSender = "rider" | "customer";

export interface OrderChatMessage {
  id: string;
  sender: OrderChatSender;
  text: string;
  /** ISO date-time. */
  timestamp: string;
}

export const ORDER_CHAT_MAX_LENGTH = 300;
/** Oldest messages are dropped beyond this, so saved data stays small. */
export const ORDER_CHAT_MAX_MESSAGES = 100;

/**
 * The chat is open while the order is on the way: picked up, not delivered or
 * cancelled, with an assigned rider.
 */
export function isOrderChatOpen(order: Order): boolean {
  return (
    order.status === "ready" &&
    order.claimed &&
    order.pickedUp === true &&
    typeof order.riderId === "string" &&
    order.riderId.length > 0
  );
}

/** How the rider tried to reach the customer during delivery. */
export type RiderContactChannel = "message" | "call";

/** Order event status used for each contact channel. */
export const RIDER_CONTACT_EVENT_STATUS: Record<RiderContactChannel, string> = {
  message: "rider_contact_message",
  call: "rider_contact_call",
};

/** Keys of the texts: the rider and the customer read each one in their own language. */
export const RIDER_QUICK_MESSAGES = [
  "orders.quickMessages.arriving",
  "orders.quickMessages.atTheDoor",
  "orders.quickMessages.cannotFindIt",
] as const;

const CUSTOMER_PHONE_PATTERN = /^\+?[0-9][0-9 ()-]{5,19}$/;

export function isValidCustomerPhone(value: unknown): value is string {
  return typeof value === "string" && CUSTOMER_PHONE_PATTERN.test(value.trim());
}

/** F6.3: the rider's prefilled WhatsApp message when arriving. */
export const RIDER_WHATSAPP_ARRIVAL_TEXT =
  "Hola, soy tu rider de OmniDrop π. Estoy en la puerta con tu pedido.";

/**
 * F6.3: one-tap WhatsApp link to the customer ("+54 2235551234" → wa.me/5492235551234).
 * WhatsApp needs the mobile 9 after +54 (Argentina); the phone call keeps the number as is.
 */
export function customerWhatsAppUrl(
  phone: unknown,
  text: string = RIDER_WHATSAPP_ARRIVAL_TEXT,
): string | null {
  if (!isValidCustomerPhone(phone)) return null;
  let digits = phone.replace(/\D/g, "");
  if (phone.trim().startsWith("+54") && !digits.startsWith("549")) digits = `549${digits.slice(2)}`;
  return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;
}

export interface RiderContactAttempt {
  channel: RiderContactChannel;
  at: number;
  actor: string;
  note?: string;
}

/** Contact attempts (messages and calls) recorded on an order, oldest first. */
export function getRiderContactAttempts(order: Order): RiderContactAttempt[] {
  const attempts: RiderContactAttempt[] = [];
  for (const event of order.events ?? []) {
    const channel = (Object.keys(RIDER_CONTACT_EVENT_STATUS) as RiderContactChannel[]).find(
      (key) => RIDER_CONTACT_EVENT_STATUS[key] === event.status,
    );
    const at = Date.parse(event.timestamp);
    if (!channel || !Number.isFinite(at)) continue;
    attempts.push({
      channel,
      at,
      actor: event.actor,
      ...(event.note ? { note: event.note } : {}),
    });
  }
  return attempts.sort((a, b) => a.at - b.at);
}

/** Demo: how long the simulated rider takes from the store to near the door. */
const DEMO_WAY_MS = 90_000;

/** Simulated position (demo only). With `now` it moves along since the pickup. */
export function getDemoRiderPosition(order: Order, now?: number): Coordinates {
  const pickup =
    order.pickupCoordinates ??
    getStore(order.storeId)?.coordinates ??
    getDemoDeliveryCoordinates(0);
  if (!order.pickedUp) return pickup;
  const delivery =
    order.deliveryCoordinates ??
    getDemoDeliveryCoordinates(Number(order.id.replace("OD-", "")) || 0);
  const pickedUpAt = now === undefined ? null : lastEventAt(order, "picked_up");
  const way = now === undefined || pickedUpAt === null ? 1 : (now - pickedUpAt) / DEMO_WAY_MS;
  const progress = 0.93 * Math.min(1, Math.max(0, way));
  return {
    latitude: pickup.latitude + (delivery.latitude - pickup.latitude) * progress,
    longitude:
      pickup.longitude + (delivery.longitude - pickup.longitude) * progress,
  };
}

export function encodeItems(
  lines: { productId: string; qty: number; price: number }[],
): string {
  return lines.map((l) => `${l.productId}:${l.qty}:${l.price}`).join(";");
}

export function decodeItems(
  encoded: string,
  products: readonly Product[] = PRODUCTS,
): OrderLine[] {
  if (!encoded) return [];
  return encoded.split(";").flatMap((chunk) => {
    const [productId, qty, price] = chunk.split(":");
    const product = getProduct(productId, products);
    const qtyNum = Number(qty);
    const priceNum = Number(price);
    if (!product || !Number.isFinite(qtyNum) || !Number.isFinite(priceNum)) return [];
    return [
      {
        productId,
        name: product.name,
        unit: product.unit,
        qty: qtyNum,
        price: priceNum,
      },
    ];
  });
}

export function formatPi(amount: number): string {
  return amount.toFixed(2);
}

const MINUTE = 60_000;

function seedOrder(
  n: number,
  storeId: string,
  customer: string,
  address: string,
  lines: { productId: string; qty: number }[],
  status: OrderStatus,
  claimed: boolean,
  minutesAgo: number,
): Order {
  const priced = lines.map((l) => ({
    ...l,
    price: getProduct(l.productId)?.price ?? 0,
  }));
  const subtotal = priced.reduce((sum, l) => sum + l.price * l.qty, 0);
  return {
    id: `OD-${1000 + n}`,
    storeId,
    customer,
    // Outside the pilot, sample addresses name the zone of their delivery point.
    address:
      ACTIVE_CITY.id === PILOT_CITY.id
        ? address
        : `${ACTIVE_CITY.zones[nearestPilotZoneIndex(PILOT_DELIVERY_POINTS[(n - 1) % PILOT_DELIVERY_POINTS.length])].name}, ${ACTIVE_CITY.name}`,
    items: encodeItems(priced),
    total: Math.round((subtotal + DELIVERY_FEE) * 100) / 100,
    status,
    claimed,
    pickedUp: status === "delivered",
    pickupPin: String((n * 7919) % 10_000).padStart(4, "0"),
    mine: false,
    createdAt: Date.now() - minutesAgo * MINUTE,
    pickupCoordinates: getStore(storeId)?.coordinates,
    deliveryCoordinates: getDemoDeliveryCoordinates(n - 1),
    distanceKm: DEMO_DISTANCE_KM,
  };
}

export function buildSeedOrders(): Order[] {
  return [
    seedOrder(1, "greenleaf", "Amara O.", "Av. Colón 2450, Mar del Plata", [
      { productId: "gl-1", qty: 2 },
      { productId: "gl-2", qty: 1 },
      { productId: "gl-3", qty: 1 },
    ], "new", false, 3),
    seedOrder(2, "risebake", "Jonas K.", "Av. Independencia 1820, Mar del Plata", [
      { productId: "rb-1", qty: 2 },
      { productId: "rb-2", qty: 2 },
    ], "new", false, 6),
    seedOrder(3, "cornerrx", "Priya S.", "San Martín 2640, Mar del Plata", [
      { productId: "rx-2", qty: 1 },
      { productId: "rx-4", qty: 2 },
    ], "new", false, 9),
    seedOrder(4, "pawsome", "Diego M.", "Av. Constitución 4810, Mar del Plata", [
      { productId: "pp-1", qty: 1 },
      { productId: "pp-3", qty: 1 },
    ], "ready", false, 14),
    seedOrder(5, "sparkgear", "Lena H.", "Av. Edison 940, Puerto, Mar del Plata", [
      { productId: "sg-2", qty: 1 },
      { productId: "sg-1", qty: 2 },
    ], "ready", false, 18),
    seedOrder(6, "greenleaf", "Tomas R.", "Güemes 2950, Mar del Plata", [
      { productId: "gl-4", qty: 1 },
      { productId: "gl-5", qty: 2 },
    ], "ready", false, 22),
    seedOrder(7, "risebake", "Sofia L.", "Alem 3720, Playa Grande, Mar del Plata", [
      { productId: "rb-3", qty: 3 },
      { productId: "rb-5", qty: 1 },
    ], "delivered", true, 55),
    seedOrder(8, "cornerrx", "Kwame A.", "Av. Luro 3150, Mar del Plata", [
      { productId: "rx-1", qty: 1 },
      { productId: "rx-3", qty: 1 },
    ], "delivered", true, 80),
  ];
}
