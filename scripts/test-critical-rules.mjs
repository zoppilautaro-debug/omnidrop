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
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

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

const { calculateRiderFee, calculateOrderFinancials, calculateOmniTokenRewards, reconcileOrder } = await import(`${ROOT}lib/omnidrop/financials.ts`);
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
  const refused = pricing.quoteCart(items, { latitude: -38.0055, longitude: -57.5426 }, promotion.id, context({ promotions: [promotion], placementRequests: expired }));
  assert.equal(refused.ok, false);
  assert.equal(refused.reason, "promotion_unavailable");

  // Same promotion while the campaign is live: 20 % off the store's products.
  const live = [campaign(NOW + HOUR)];
  assert.equal(pricing.isPromotionActive(promotion, live, NOW), true);
  const quoted = pricing.quoteCart(items, { latitude: -38.0055, longitude: -57.5426 }, promotion.id, context({ promotions: [promotion], placementRequests: live }));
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

test("no order paid with Pi leaves OmniDrop in the red", () => {
  const home = { latitude: -38.0055, longitude: -57.5426 };
  let orders = 0;
  let free = 0;
  for (const product of data.PRODUCTS) {
    for (const qty of [1, 2, 3, 5, 8, 20]) {
      for (const km of [0, 1, 2, 2.1, 3, 4, 4.1, 5, 6, 8, 10, 14]) {
        for (const offer of [null, { kind: "discount", discountPercent: 30 }, { kind: "free_delivery" }]) {
          const promotion = offer && { id: "p", storeId: product.storeId, title: "P", createdAt: 1, approval: "approved", ...offer };
          const quote = pricing.quoteCart([{ productId: product.id, qty }], home, promotion?.id ?? null, context({
            promotions: promotion ? [promotion] : [],
            storeCoordinates: () => ({ latitude: home.latitude + km / 111.19, longitude: home.longitude }),
          }));
          assert.equal(quote.ok, true);
          const order = pricing.authorizeStoreOrder(quote.stores[0], { freeDelivery: false, commissionPercent: null });
          assert.ok(order.split_admin_pi >= 0, `${product.id} x${qty}, ${km} km, ${offer?.kind}: ${order.split_admin_pi}`);
          assert.equal(order.split_rider_pi, quote.stores[0].riderFeePi); // the rider's fee is never cut
          for (const level of [0, 0.05, 0.1, 0.2]) {
            const bonus = pricing.affordableBonusPi(order, level);
            assert.ok(bonus >= 0 && bonus <= level);
            assert.ok(pricing.roundPi(order.split_admin_pi - bonus) >= 0);
          }
          orders += 1;
          if (order.freeDelivery) free += 1;
        }
      }
    }
  }
  assert.ok(free > 0 && free < orders); // the offer still works on the purchases that cover it
  // An errand leaves no commission, so there is nothing to take a bonus from.
  assert.equal(pricing.affordableBonusPi({ isCourier: true, total: 0.75, split_rider_pi: 0.75, split_admin_pi: 0 }, 0.2), 0);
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

// --- Bloque 5: accounting and idempotent ledger -----------------------------

const ledger = await import(`${ROOT}lib/omnidrop/ledger-server.ts`);

/** A store order with free delivery, saved the way checkout saves it. */
function freeDeliveryOrder() {
  const product = data.PRODUCTS[0];
  const subtotal = pricing.roundPi(product.price * 3);
  const commission = pricing.roundPi((subtotal * 5) / 100);
  const riderFee = 0.75;
  return {
    id: "OD-LEDGER",
    storeId: product.storeId,
    customer: "@test",
    address: "Centro",
    items: data.encodeItems([{ productId: product.id, qty: 3, price: product.price }]),
    total: subtotal, // the customer does not pay the rider fee
    status: "delivered",
    claimed: true,
    pickedUp: true,
    riderId: "r1",
    claimedByRiderId: "r1",
    claimedAt: NOW - 20 * 60_000,
    deliveredAt: NOW,
    mine: false,
    createdAt: NOW - 30 * 60_000,
    freeDelivery: true,
    platformCommissionPercent: 5,
    split_merchant_pi: pricing.roundPi(subtotal - commission),
    split_rider_pi: riderFee,
    split_admin_pi: pricing.roundPi(commission - riderFee),
  };
}

test("free delivery never shows as a negative commission and the accounts close", () => {
  const order = freeDeliveryOrder();
  const financials = calculateOrderFinancials(order, config);
  // OmniDrop's commission stays >= 0; the subsidy is the platform's, apart.
  assert.ok(financials.commissionGrossPi >= 0);
  assert.equal(financials.deliverySubsidyPi, 0.75);
  assert.equal(financials.platformNetPi, pricing.roundPi(financials.commissionGrossPi - 0.75));
  // Store + rider + OmniDrop net = what the customer paid, exactly.
  assert.equal(
    pricing.roundPi(financials.splitMerchantPi + financials.splitRiderPi + financials.platformNetPi),
    financials.customerChargePi,
  );
  // Same as: owed to store + rider + commission − subsidy.
  assert.equal(
    pricing.roundPi(
      financials.splitMerchantPi + financials.splitRiderPi + financials.commissionGrossPi - financials.deliverySubsidyPi,
    ),
    order.total,
  );
  // The server ledger uses the same rule.
  const money = pricing.orderObligations(order);
  assert.equal(money.commissionPi, financials.commissionGrossPi);
  assert.equal(pricing.roundPi(money.merchantPi + money.riderPi + money.netPlatformPi), money.chargePi);

  // A mandado paid with a free-delivery coupon: no commission, the platform covers the rider.
  const courier = pricing.orderObligations({ isCourier: true, freeDelivery: true, total: 0, split_rider_pi: 1.15, split_admin_pi: 0 });
  assert.equal(courier.commissionPi, 0);
  assert.equal(courier.netPlatformPi, -1.15);
  assert.equal(pricing.roundPi(courier.merchantPi + courier.riderPi + courier.netPlatformPi), courier.chargePi);
});

test("the /admin breakdown closes, and one Pi payment covers its whole cart", () => {
  const check = (order, orders = [order], products) =>
    reconcileOrder(order, calculateOrderFinancials(order, config, products), orders);
  const free = freeDeliveryOrder();
  assert.deepEqual([check(free).chargePi, check(free).differencePi], [free.total, 0]);
  // Every kind of order as the server prices it, in fractions that do not round evenly.
  for (const subtotalPi of [0.1, 1.17, 9.99, 33.33]) {
    for (const promoDiscountPi of [0, 0.07]) {
      for (const promotionFreeDelivery of [false, true]) {
        const discountedSubtotalPi = pricing.roundPi(subtotalPi - promoDiscountPi);
        const amounts = pricing.authorizeStoreOrder(
          { storeId: free.storeId, lines: [], subtotalPi, promoDiscountPi, discountedSubtotalPi, distanceKm: 3,
            riderFeePi: 0.75, promotionFreeDelivery, commissionPercent: 5, totalPi: 0 },
          { freeDelivery: false, commissionPercent: null },
        );
        const order = { ...free, items: `${data.PRODUCTS[0].id}:1:${subtotalPi}`, ...amounts };
        assert.equal(check(order).differencePi + 0, 0, JSON.stringify(amounts));
        // A product deleted from the catalog does not change what was charged.
        assert.deepEqual([check(order, [order], []).chargePi, check(order, [order], []).differencePi + 0], [amounts.total, 0]);
      }
    }
  }
  const courier = { ...free, isCourier: true, items: "", total: 1.15, freeDelivery: undefined, riderFeePi: 1.15,
    split_merchant_pi: 0, split_rider_pi: 1.15, split_admin_pi: 0 };
  assert.equal(check(courier).differencePi, 0);
  assert.equal(check({ ...courier, freeDelivery: true, total: 0 }).differencePi, 0);
  // Money that its parts do not explain is shown, never hidden.
  assert.equal(check({ ...free, total: free.total + 1 }).differencePi, 1);

  const paid = (id, total, amountPi) => ({ ...free, id, total, payment: { paymentId: "pay-1", txid: "tx-1", amountPi } });
  const cart = [paid("OD-1", 2.35, 5.9), paid("OD-2", 3.55, 5.9)];
  assert.deepEqual([check(cart[0], [...cart, free]).paidOrders, check(cart[0], cart).paymentDifferencePi], [2, 0]);
  assert.equal(check(cart[0], [cart[0]]).paymentDifferencePi, 3.55); // an order of the cart was never created
  assert.deepEqual([check(free).paidOrders, check(free).paymentDifferencePi], [0, 0]);
});

test("ledger effects use fixed ids, so a retry never duplicates them", () => {
  const order = freeDeliveryOrder();
  const first = ledger.deliveryLedgerEntries(order, "uid-1", NOW, "demo_sync");
  const retry = ledger.deliveryLedgerEntries(order, "uid-1", NOW, "demo_sync");
  assert.deepEqual(first.map((entry) => entry.id), retry.map((entry) => entry.id));
  assert.equal(new Set(first.map((entry) => entry.id)).size, first.length);
  // $OMNI with the rules the app already uses (customer counted on the server).
  const omni = calculateOmniTokenRewards({ ...order, mine: true }, NOW);
  const omniEntries = Object.fromEntries(first.filter((entry) => entry.currency === "OMNI").map((entry) => [entry.actor_role, entry.amount]));
  assert.equal(omniEntries.customer, omni.customer);
  assert.equal(omniEntries.rider, omni.rider);
  // Refund: one id per order, the amount the customer paid.
  const refund = ledger.refundLedgerEntry({ ...order, status: "cancelled" }, "uid-1", "demo_sync");
  assert.equal(refund.id, "refund:OD-LEDGER");
  assert.equal(refund.amount, order.total);
  assert.equal(refund.actor_uid, "uid-1");
});

test("the ledger counts the rider's bonus, and only an order paid with Pi leaves Pi owed", () => {
  const owed = (order) => Object.fromEntries(
    ledger.deliveryLedgerEntries(order, "uid-1", NOW, "x")
      .filter((entry) => entry.currency === "PI_OBLIGATION")
      .map((entry) => [entry.actor_role, entry.amount]),
  );
  const paid = {
    ...freeDeliveryOrder(), freeDelivery: undefined, total: 20.5, split_merchant_pi: 19, split_rider_pi: 0.5, split_admin_pi: 1,
    riderPerformanceBonusPi: 0.2, payment: { paymentId: "pay-1", txid: "tx-1", amountPi: 20.5 },
  };
  assert.deepEqual(owed(paid), { merchant: 19, rider: 0.7, platform: 0.8 }); // 20.5, what the customer paid
  // Free delivery and a bonus together still close.
  const both = Object.values(owed({ ...freeDeliveryOrder(), riderPerformanceBonusPi: 0.1, payment: paid.payment }));
  assert.equal(pricing.roundPi(both.reduce((sum, amount) => sum + amount, 0)), freeDeliveryOrder().total);
  // A mandado with the simulated balance: its $OMNI, and no debt in Pi.
  const courier = { ...paid, isCourier: true, items: "", payment: undefined };
  assert.deepEqual(owed(courier), {});
  assert.ok(ledger.deliveryLedgerEntries(courier, "uid-1", NOW, "x").some((entry) => entry.currency === "OMNI"));
});

test("the rider's 45 minutes do not count the time the store takes to prepare", () => {
  const minutes = (value) => NOW + value * 60_000;
  const delivered = (readyAt) => ({
    ...freeDeliveryOrder(), status: "delivered", riderId: "rider-demo-001", claimedAt: NOW,
    events: [{ status: "ready", actor: "merchant_greenleaf", timestamp: new Date(readyAt).toISOString() }],
  });
  const inTime = (readyAt, at) => calculateOmniTokenRewards(delivered(readyAt), at).riderRecordTime;
  assert.deepEqual([inTime(minutes(30), minutes(70)), inTime(minutes(30), minutes(76))], [true, false]); // taken while it was prepared
  assert.deepEqual([inTime(minutes(-10), minutes(44)), inTime(minutes(-10), minutes(46))], [true, false]); // taken once it was ready
});

// --- Bloque 6C-fix3: bottom elements clear the phone's system bar ----------

test("bottom-fixed UI uses the shared safe-area variables", () => {
  const roots = ["components", "app"];
  const files = [];
  const walk = (dir) => {
    for (const name of readdirSync(dir)) {
      const path = join(dir, name);
      if (statSync(path).isDirectory()) {
        if (path.replace(/\\/g, "/") !== "components/ui") walk(path);
      } else if (/\.(tsx|ts)$/.test(name)) files.push(path);
    }
  };
  roots.forEach(walk);
  const problems = [];
  for (const file of files) {
    readFileSync(file, "utf8").split(/\r?\n/).forEach((line, index) => {
      const where = `${file.replace(/\\/g, "/")}:${index + 1}`;
      // Android may report the inset as 0: always go through --omni-bottom-safe.
      if (line.includes("env(safe-area-inset-bottom")) problems.push(`${where} uses env(safe-area-inset-bottom) directly`);
      // A fixed element at the bottom must clear the system bar or the tab bar.
      if (/\bfixed\b/.test(line) && /\bbottom-/.test(line) && !/--omni-(bottom-safe|nav-offset)/.test(line)) {
        problems.push(`${where} is fixed at the bottom without --omni-bottom-safe / --omni-nav-offset`);
      }
    });
  }
  assert.deepEqual(problems, []);
});
