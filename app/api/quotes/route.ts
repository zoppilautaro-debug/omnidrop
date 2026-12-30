import { readStoreOperations, unavailableStoreResponse } from "@/lib/omnidrop/store-availability-server";
import { randomUUID } from "node:crypto";
import { getSupabaseAdminClient } from "@/lib/supabase/server";
import { ACTIVE_CITY } from "@/lib/omnidrop/cities";
import { PRODUCTS, distanceBetweenKm, getStore, readCoveredPoint, type Product } from "@/lib/omnidrop/data";
import { calculateRiderFee } from "@/lib/omnidrop/financials";
import {
  DEFAULT_PRICING_CONFIG,
  RATE_LOCK_MS,
  quoteCart,
  roundPi,
  withDemoPromotionList,
  type PricingConfig,
  type PricingContext,
} from "@/lib/omnidrop/pricing";
import type { MerchantPromotion, PlacementRequest } from "@/contexts/merchant-operations-context";
import {
  finite,
  isRecord,
  rateLimitedReply,
  readBody,
  recentRowTimes,
  reply,
  resolveActor,
  text,
  type AdminClient,
  type JsonRecord,
} from "@/app/api/orders/shared";
import { isDemoLocalEnv } from "@/lib/system-config";

/**
 * POST /api/quotes — authoritative quote on the server (Bloque 4C).
 *
 * Delivery: { mode: "delivery", items: [{ productId, qty }], address,
 *             deliveryCoordinates, promotionId?, cityId? }
 * Mandado:  { mode: "courier", pickupCoordinates, deliveryCoordinates, cityId? }
 *
 * The coordinates are the points the customer confirmed on the map. The server
 * measures the distance between them (a distance sent by the device is
 * ignored) and POST /api/orders copies them from the quote into the order.
 *
 * Recalculates with the base catalog + the shared state (stock, pauses,
 * promotions, placements, platform config): prices, promotion validity by
 * the server clock, distance-tier delivery fee per store, and a 15-minute
 * Rate Lock by the server clock. The quote is saved in omnidrop_quotes and
 * POST /api/orders validates orders against it (quoteId).
 *
 * Callers: demo sync key (while demo sync is on) or a verified Pi session.
 * R10: at most 10 quotes per minute and 60 per hour per Pi user, counted in
 * omnidrop_quotes (not in demo_local).
 */

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const QUOTES_TABLE = "omnidrop_quotes";
const MAX_ITEMS = 60;

/** Pricing context from the shared state; base catalog and defaults when missing. */
async function loadPricingContext(client: AdminClient, now: number): Promise<PricingContext | null> {
  const shared = await readStoreOperations(client);
  if (!shared) return null;
  const { platform, operations, actorStatuses, hours, ownStores } = shared;
  const placeOf = (storeId: string) => getStore(storeId)?.coordinates ?? ownStores.get(storeId)?.coordinates;

  const config: PricingConfig = { ...DEFAULT_PRICING_CONFIG };
  for (const field of Object.keys(DEFAULT_PRICING_CONFIG) as (keyof PricingConfig)[]) {
    const value = finite(platform[field], 0);
    if (value !== null) config[field] = value;
  }
  if (config.piExchangeRate <= 0) config.piExchangeRate = DEFAULT_PRICING_CONFIG.piExchangeRate;

  const customProducts = (Array.isArray(operations.customProducts) ? operations.customProducts : []).filter(
    (product): product is Product =>
      isRecord(product) &&
      typeof product.id === "string" &&
      typeof product.storeId === "string" &&
      typeof product.price === "number" &&
      Number.isFinite(product.price) &&
      product.price >= 0 &&
      placeOf(product.storeId) !== undefined,
  );
  const records = <T,>(value: unknown): T[] => (Array.isArray(value) ? (value.filter(isRecord) as T[]) : []);
  const dictionary = <T,>(value: unknown): Record<string, T> => (isRecord(value) ? (value as Record<string, T>) : {});

  return {
    config,
    products: [...PRODUCTS, ...customProducts],
    removedProductIds: (Array.isArray(operations.removedProductIds) ? operations.removedProductIds : []).filter(
      (id): id is string => typeof id === "string",
    ),
    stockStatus: dictionary<boolean>(operations.stockStatus),
    promotions: withDemoPromotionList(records<MerchantPromotion>(operations.promotions)),
    placementRequests: records<PlacementRequest>(operations.placementRequests),
    ...hours,
    actorStatuses,
    storeCoordinates: placeOf,
    now,
  };
}

export async function POST(request: Request) {
  const client = getSupabaseAdminClient();
  if (!client) return reply(503, { ok: false, reason: "supabase_not_configured" });
  const auth = await resolveActor(request, client);
  if ("response" in auth) return auth.response;
  const { actor } = auth;

  if (actor.kind === "pi" && !isDemoLocalEnv()) {
    const now = Date.now();
    const times = await recentRowTimes(client, QUOTES_TABLE, actor.uid, now - 60 * 60_000, 60);
    if (times && times.length >= 60) return rateLimitedReply(600);
    if (times && times.filter((at) => at > now - 60_000).length >= 10) return rateLimitedReply(60);
  }

  const body = await readBody(request);
  const cityId = text(body?.cityId) ?? ACTIVE_CITY.id;
  // The server prices the active pilot city only.
  if (cityId !== ACTIVE_CITY.id) return reply(422, { ok: false, reason: "city_unavailable" });
  const mode = body?.mode === "courier" ? "courier" : "delivery";
  const now = Date.now();
  const context = await loadPricingContext(client, now).catch(() => null);
  if (!context) return reply(503, unavailableStoreResponse);
  let expiresAt = now + RATE_LOCK_MS;
  let payload: JsonRecord;
  let totalPi: number;
  const deliveryCoordinates = readCoveredPoint(body?.deliveryCoordinates);
  const pickupCoordinates = readCoveredPoint(body?.pickupCoordinates);
  if (!deliveryCoordinates || (mode === "courier" && !pickupCoordinates)) {
    return reply(422, { ok: false, reason: "location_required" });
  }
  if (mode === "courier" && pickupCoordinates) {
    const distanceKm = distanceBetweenKm(pickupCoordinates, deliveryCoordinates);
    const riderFeePi = calculateRiderFee(distanceKm, context.config);
    totalPi = riderFeePi;
    payload = {
      mode, pickupCoordinates, deliveryCoordinates, distanceKm, riderFeePi, totalPi,
      piExchangeRate: context.config.piExchangeRate,
    };
  } else {
    const rawItems: unknown[] | null = Array.isArray(body?.items) ? (body?.items as unknown[]) : null;
    if (!rawItems || rawItems.length === 0 || rawItems.length > MAX_ITEMS) {
      return reply(422, { ok: false, reason: "invalid_items" });
    }
    const items = rawItems.map((item) => ({
      productId: isRecord(item) && typeof item.productId === "string" ? item.productId : "",
      qty: isRecord(item) && typeof item.qty === "number" ? item.qty : 0,
    }));
    const address = text(body?.address)?.slice(0, 300) ?? "";
    const quote = quoteCart(items, deliveryCoordinates, text(body?.promotionId), context);
    if (!quote.ok) return reply(422, { ok: false, reason: quote.reason, detail: quote.detail ?? null });
    if (quote.closingAt !== null) expiresAt = Math.min(expiresAt, quote.closingAt);
    totalPi = quote.totalPi;
    payload = { mode, address, deliveryCoordinates, items, ...quote };
  }

  const id = `Q-${randomUUID()}`;
  const { error } = await client.from(QUOTES_TABLE).insert({
    id,
    customer_uid: actor.kind === "pi" ? actor.uid : null,
    city_id: cityId,
    payload: { ...payload, createdBy: actor.label },
    total_pi: roundPi(totalPi),
    expires_at: new Date(expiresAt).toISOString(),
    used_order_ids: [],
  });
  if (error) return reply(503, { ok: false, reason: "quotes_unavailable", table: QUOTES_TABLE });

  return reply(201, {
    ok: true,
    quote: { id, cityId, expiresAt, createdAt: now, ...payload, totalPi: roundPi(totalPi) },
  });
}
