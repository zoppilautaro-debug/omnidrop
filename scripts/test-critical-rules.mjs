// Critical pricing rules of OmniDrop (Bloque 4C).
//
// Run:  node --no-warnings --test scripts/test-critical-rules.mjs
//
// No extra dependencies: Node runs the TypeScript modules directly (type
// stripping) and the small hook below maps the "@/..." imports to the
// project root, like tsconfig does.

import { register } from "node:module";
import { pathToFileURL } from "node:url";
import test from "node:test";
import assert from "node:assert/strict";

const ROOT = pathToFileURL(`${process.cwd()}/`).href;
const aliasHook = `
export async function resolve(specifier, context, next) {
  if (specifier.startsWith("@/")) {
    const path = specifier.slice(2);
    return next(new URL(path.endsWith(".ts") ? path : path + ".ts", ${JSON.stringify(ROOT)}).href, context);
  }
  return next(specifier, context);
}`;
register(`data:text/javascript,${encodeURIComponent(aliasHook)}`, import.meta.url);

const { calculateRiderFee, calculateOrderFinancials } = await import(`${ROOT}lib/omnidrop/financials.ts`);
const pricing = await import(`${ROOT}lib/omnidrop/pricing.ts`);
const data = await import(`${ROOT}lib/omnidrop/data.ts`);

const config = { ...pricing.DEFAULT_PRICING_CONFIG };
const NOW = Date.UTC(2026, 11, 1, 15, 0, 0);
const HOUR = 3_600_000;

/** Pricing context with the base catalog and nothing paused. */
function context(overrides = {}) {
  return {
    config,
    products: data.PRODUCTS,
    removedProductIds: [],
    stockStatus: {},
    promotions: [],
    placementRequests: [],
    storePauses: {},
    storeClosures: {},
    actorStatuses: {},
    storeCoordinates: (storeId) => data.getStore(storeId)?.coordinates,
    now: NOW,
    ...overrides,
  };
}

test("rider fee by distance tiers", () => {
  const cases = [
    [1.5, 0.5],
    [2.0, 0.5],
    [2.1, 0.75],
    [4.0, 0.75],
    [5.0, 1.15],
  ];
  for (const [km, fee] of cases) {
    assert.equal(calculateRiderFee(km, config), fee, `${km} km`);
  }
});

test("an expired campaign promotion gives no discount", () => {
  const product = data.PRODUCTS[0];
  const promotion = {
    id: `${pricing.PLACEMENT_OFFER_PROMOTION_PREFIX}REQ-1`,
    storeId: product.storeId,
    title: "20% OFF",
    kind: "discount",
    discountPercent: 20,
    createdAt: NOW - 10 * 24 * HOUR,
    approval: "approved",
  };
  const campaign = (featuredUntil) => ({
    id: "REQ-1",
    storeId: product.storeId,
    days: 7,
    paymentPreference: "pi",
    createdAt: NOW - 10 * 24 * HOUR,
    approval: "approved",
    reviewedAt: NOW - 9 * 24 * HOUR,
    weekStart: NOW - 9 * 24 * HOUR,
    featuredUntil,
  });
  const items = [{ productId: product.id, qty: 2 }];

  // Campaign ended an hour ago (server clock): not active, quote refused.
  const expired = [campaign(NOW - HOUR)];
  assert.equal(pricing.isPromotionActive(promotion, expired, NOW), false);
  const refused = pricing.quoteCart(items, "Centro", promotion.id, context({ promotions: [promotion], placementRequests: expired }));
  assert.equal(refused.ok, false);
  assert.equal(refused.reason, "promotion_unavailable");

  // Same promotion while the campaign is live: 20 % off the store's products.
  const live = [campaign(NOW + HOUR)];
  assert.equal(pricing.isPromotionActive(promotion, live, NOW), true);
  const quoted = pricing.quoteCart(items, "Centro", promotion.id, context({ promotions: [promotion], placementRequests: live }));
  assert.equal(quoted.ok, true);
  assert.equal(quoted.promoDiscountPi, pricing.roundPi(product.price * 2 * 0.2));

  // A promotion that is not approved never applies.
  assert.equal(pricing.isPromotionActive({ ...promotion, id: "plain", approval: "pending" }, live, NOW), false);
});

test("free delivery keeps the rider's fee (the platform covers it)", () => {
  const split = pricing.splitOrder({
    discountedSubtotalPi: 10,
    riderFeePi: 0.75,
    commissionPercent: 5,
    freeDelivery: true,
  });
  assert.equal(split.riderPi, 0.75);
  assert.equal(split.customerPaysPi, 10);
  assert.equal(split.platformPi, -0.25); // 0.50 commission − 0.75 subsidy
  assert.equal(pricing.roundPi(split.merchantPi + split.riderPi + split.platformPi), split.customerPaysPi);

  // Same rule in the order breakdown shown across the app.
  const product = data.PRODUCTS[0];
  const order = {
    id: "OD-TEST",
    storeId: product.storeId,
    customer: "@test",
    address: "Centro",
    items: data.encodeItems([{ productId: product.id, qty: 1, price: product.price }]),
    total: product.price,
    status: "delivered",
    claimed: true,
    mine: false,
    createdAt: NOW,
    freeDelivery: true,
    riderFeePi: 0.75,
  };
  const financials = calculateOrderFinancials(order, config);
  assert.equal(financials.riderFeePi, 0.75);
  assert.equal(financials.totalPi, product.price);
});

test("a server-authorized order only accepts claims it cannot see yet", () => {
  const store = {
    storeId: "s",
    lines: [],
    subtotalPi: 10,
    promoDiscountPi: 0,
    discountedSubtotalPi: 10,
    distanceKm: 3,
    riderFeePi: 0.75,
    promotionFreeDelivery: false,
    commissionPercent: 5,
    totalPi: 10.75,
  };
  // Merchant $OMNI benefit (−1 point) is accepted; a bigger cut is not.
  assert.equal(pricing.authorizeStoreOrder(store, { freeDelivery: false, commissionPercent: 4 }).platformCommissionPercent, 4);
  assert.equal(pricing.authorizeStoreOrder(store, { freeDelivery: false, commissionPercent: 1 }).platformCommissionPercent, 5);
  // The total is the server's, whatever the device sent.
  assert.equal(pricing.authorizeStoreOrder(store, { freeDelivery: false, commissionPercent: null }).total, 10.75);
});
