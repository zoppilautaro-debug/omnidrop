"use client";

import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import dynamic from "next/dynamic";
import {
  BadgeCheck,
  Bell,
  Bike,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  Copy,
  Heart,
  Headphones,
  Home,
  Info,
  MapPin,
  Package,
  ReceiptText,
  Search,
  ShoppingBasket,
  ShoppingCart,
  Star,
  Store as StoreIconLucide,
  Tag,
  Sparkles,
  TicketPercent,
  Truck,
  UserRound,
  Wallet,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { CartSheet } from "@/components/omnidrop/cart-sheet";
import { OrderCard, OrderCover } from "@/components/omnidrop/order-card";
import { OrderProgress, OrderTracking } from "@/components/omnidrop/order-tracking";
import { EvaluatorInvite } from "@/components/omnidrop/evaluator-guide";
import { MainnetNotice } from "@/components/omnidrop/mainnet-notice";
import { CheckoutEnd, CheckoutHandoffNotice } from "@/components/omnidrop/checkout-handoff-notice";
import { BrandCover, COVER_BUTTON } from "@/components/omnidrop/splash-screen";
import { useBrandReady } from "@/lib/omnidrop/brand-cover";
import { useCheckoutHandoff, type PendingPurchase } from "@/lib/omnidrop/checkout-handoff";
import { canReturnToApp, HANDOFF_PARAM, isNativeApp } from "@/lib/omnidrop/native-app";
import { cancelledNotice, storeTagline } from "@/lib/omnidrop/saved-notes";
import { PINET_URL } from "@/lib/system-config";
import { OrderSettlement } from "@/components/omnidrop/order-settlement";
import { Price } from "@/components/omnidrop/price";
import { formatKm, formatPi } from "@/lib/currency-context";
import { AdminPanelLink, AndroidAppBanner, AndroidAppCard } from "@/components/omnidrop/native-entry";
import { CustomerPreferences } from "@/components/omnidrop/customer-preferences";
import { LanguageSelector } from "@/components/omnidrop/language-selector";
import { NavigationPrompts } from "@/components/omnidrop/navigation-prompts";
import { OmniBackButton } from "@/components/omnidrop/omni-back-button";
import { StoreIcon } from "@/components/omnidrop/store-icon";
import { FoodPhoto, StoreMenu } from "@/components/omnidrop/store-menu";
import {
  CATEGORY_THEMES,
  DEMO_PROMOTION_PHOTO,
  PROMO_PHOTOS,
  getProductPhoto,
  getStoreCoverPhoto,
  getStoreTheme,
  type CategoryTheme,
  type CategoryThemeId,
} from "@/lib/omnidrop/category-theme";
import { ACTIVE_CITY, DIAL_CODES, type DialCode } from "@/lib/omnidrop/cities";
import { PhoneField, formatPhone, isValidPhone } from "@/components/omnidrop/role-onboarding-form";
import { AlertSetupNotice } from "@/components/omnidrop/alert-setup";
import { usePhoneAlarm } from "@/lib/omnidrop/native-alerts";
import { orderNews } from "@/lib/omnidrop/order-news";
import { askSystemNotices, playDoorbellAlert, showSystemNotice, useNewItemAlert } from "@/lib/omnidrop/sound";
import { SupportTicketList } from "@/components/omnidrop/support-ticket-list";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { useOmniNavigation, usePageScroll } from "@/contexts/omnidrop-navigation-context";
import { usePiAuth } from "@/contexts/pi-auth-context";
import { usePlatformConfig } from "@/contexts/platform-config-context";
import {
  PLACEMENT_OFFER_PROMOTION_PREFIX,
  useMerchantOperations,
  type MerchantPromotion,
  type PlacementOffer,
} from "@/contexts/merchant-operations-context";
import { StoreStatus } from "./store-hours";
import { useTranslation } from "@/lib/i18n";
import {
  distanceBetweenKm,
  getDeliveryCoordinatesForAddress,
  getDeliveryEstimate,
  readCoveredPoint,
  type Coordinates,
  decodeItems,
  getProduct,
  getTrackingStage,
  storeHasCategory,
  type Order,
  type Store,
} from "@/lib/omnidrop/data";
import { calculateOmniTokenRewards, calculateRiderFee } from "@/lib/omnidrop/financials";
import { isStoreId } from "@/lib/omnidrop/own-stores";
import { freeDeliveryMinimumPi, roundPi } from "@/lib/omnidrop/pricing";
import { useOmnidrop } from "@/lib/omnidrop/store";

type CustomerTab = "home" | "super" | "promotions" | "orders" | "profile";
type HomeCategory =
  | "coffee"
  | "greengrocer"
  | "iceCream"
  | "bakery"
  | "drinks"
  | "supermarket"
  | "pharmacy"
  | "errands";
type SuperCategory = "all" | "supermarkets" | "drinks" | "kiosks" | "fruits";
type OrderFilter = "active" | "delivered" | "cancelled";
type ProfilePage =
  | "personal"
  | "coupons"
  | "plus"
  | "help"
  | "help/issue"
  | "addresses"
  | "favorites"
  | "wallet"
  | "notifications"
  | "legal";

type CustomerHelpIssue =
  | "delayed"
  | "missing"
  | "pi_payment"
  | "support";

const CUSTOMER_HELP_ISSUES: {
  id: CustomerHelpIssue;
  category: string;
  issue: string;
  protocol: string;
  labelKey: string;
  categoryKey: string;
  protocolKey: string;
}[] = [
  {
    id: "delayed",
    category: "customer.help.categories.delayed",
    issue: "customer.help.issues.delayed",
    protocol: "customer.help.protocols.delayed",
    labelKey: "customer.help.issues.delayed",
    categoryKey: "customer.help.categories.delayed",
    protocolKey: "customer.help.protocols.delayed",
  },
  {
    id: "missing",
    category: "customer.help.categories.incorrect",
    issue: "customer.help.issues.missing",
    protocol: "customer.help.protocols.missing",
    labelKey: "customer.help.issues.missing",
    categoryKey: "customer.help.categories.incorrect",
    protocolKey: "customer.help.protocols.missing",
  },
  {
    id: "pi_payment",
    category: "customer.help.categories.payment",
    issue: "customer.help.issues.piPayment",
    protocol: "customer.help.protocols.piPayment",
    labelKey: "customer.help.issues.piPayment",
    categoryKey: "customer.help.categories.payment",
    protocolKey: "customer.help.protocols.piPayment",
  },
  {
    id: "support",
    category: "customer.help.categories.support",
    issue: "customer.help.issues.support",
    protocol: "customer.help.protocols.support",
    labelKey: "customer.help.issues.support",
    categoryKey: "customer.help.categories.support",
    protocolKey: "customer.help.protocols.support",
  },
];

const LocationPicker = dynamic(
  () => import("@/components/omnidrop/location-picker").then((module) => module.LocationPicker),
  { ssr: false },
);

const ADDRESS_KEY = "omnidrop_delivery_address";
const POINT_KEY = "omnidrop_delivery_point";
const FAVORITES_KEY = "omnidrop_customer_favorites";
// v1.5.1: a new name, so an "off" saved before no longer counts: the alerts start on.
const NOTIFICATIONS_KEY = "omnidrop_customer_alerts_on";
// F6.3: last phone typed for the rider, saved as "+54 2235551234" on this phone only.
const PHONE_KEY = "omnidrop_customer_phone";
// Demo address of the active city (lib/omnidrop/cities.ts), never used to deliver in the pilot.
const DEFAULT_ADDRESS = ACTIVE_CITY.demoAddresses[0];

/** A point the customer confirmed on the map, with the address it was confirmed for. */
interface ConfirmedPlace {
  address: string;
  point: Coordinates;
}
type PlaceTarget = "delivery" | "pickup" | "dropoff";
const DEFAULT_PLACE: ConfirmedPlace = {
  address: DEFAULT_ADDRESS,
  point: getDeliveryCoordinatesForAddress(DEFAULT_ADDRESS),
};

/** The confirmed point while the text is still the same address, else null. */
function pointFor(address: string, place: ConfirmedPlace | null): Coordinates | null {
  return place && place.address === address.trim() ? place.point : null;
}

function readSavedPlace(): ConfirmedPlace | null {
  const saved: unknown = JSON.parse(window.localStorage.getItem(POINT_KEY) ?? "null");
  if (typeof saved !== "object" || saved === null) return null;
  const { address, point } = saved as Record<string, unknown>;
  const covered = readCoveredPoint(point);
  return typeof address === "string" && covered ? { address, point: covered } : null;
}
const STORE_RATINGS: Record<string, string> = {
  greenleaf: "4.9",
  cornerrx: "4.7",
  risebake: "4.8",
  pawsome: "4.9",
  sparkgear: "4.6",
};
/**
 * Multi-rubro: a store appears in every home category it sells in
 * (Store.categories in lib/omnidrop/data.ts). "errands" is the Mandado flow.
 */
function storeInHomeCategory(store: Store, category: HomeCategory): boolean {
  return category !== "errands" && storeHasCategory(store, category);
}

/** Sheets and dialogs over a page: they never change which page is behind. */
const CUSTOMER_OVERLAYS: readonly string[] = ["cart", "errands", "language", "map"];

const CUSTOMER_TABS: {
  id: CustomerTab;
  labelKey: string;
  Icon: typeof Home;
}[] = [
  { id: "home", labelKey: "customer.tabs.home", Icon: Home },
  { id: "super", labelKey: "customer.tabs.super", Icon: ShoppingBasket },
  { id: "promotions", labelKey: "customer.tabs.promotions", Icon: Tag },
  { id: "orders", labelKey: "customer.tabs.orders", Icon: ReceiptText },
  { id: "profile", labelKey: "customer.tabs.profile", Icon: UserRound },
];

/** The 8 home categories with their visual theme (lib/omnidrop/category-theme.ts). */
const HOME_CATEGORIES: {
  id: HomeCategory;
  labelKey: string;
  theme: CategoryThemeId;
  featured?: boolean;
}[] = [
  // The 5 tempting food categories first (Helados is the hero tile), then
  // Supermercados as a wide tile; pharmacy and errands go to a secondary
  // access below.
  { id: "iceCream", labelKey: "customer.categories.iceCream", theme: "icecream", featured: true },
  { id: "bakery", labelKey: "customer.categories.bakery", theme: "bakery", featured: true },
  { id: "coffee", labelKey: "customer.categories.coffee", theme: "cafe", featured: true },
  { id: "greengrocer", labelKey: "customer.categories.greengrocer", theme: "greengrocer", featured: true },
  { id: "drinks", labelKey: "customer.categories.drinks", theme: "drinks", featured: true },
  { id: "supermarket", labelKey: "customer.categories.supermarket", theme: "supermarket", featured: true },
  { id: "pharmacy", labelKey: "customer.categories.pharmacy", theme: "pharmacy" },
  { id: "errands", labelKey: "customer.categories.errands", theme: "errands" },
];

const SUPER_CATEGORIES: { id: SuperCategory; labelKey: string }[] = [
  { id: "all", labelKey: "customer.super.all" },
  { id: "supermarkets", labelKey: "customer.super.supermarkets" },
  { id: "drinks", labelKey: "customer.super.drinks" },
  { id: "kiosks", labelKey: "customer.super.kiosks" },
  { id: "fruits", labelKey: "customer.super.fruits" },
];

const PROFILE_QUICK_LINKS: {
  page: ProfilePage;
  labelKey: string;
  Icon: typeof Info;
}[] = [
  { page: "personal", labelKey: "customer.profile.personal", Icon: UserRound },
  { page: "coupons", labelKey: "customer.profile.coupons", Icon: TicketPercent },
  { page: "plus", labelKey: "customer.profile.plus", Icon: Star },
  { page: "help", labelKey: "customer.profile.help", Icon: Info },
];

const PROFILE_LINKS: { page: ProfilePage; labelKey: string; Icon: typeof MapPin }[] = [
  { page: "addresses", labelKey: "customer.profile.addresses", Icon: MapPin },
  { page: "favorites", labelKey: "customer.profile.favorites", Icon: Heart },
  { page: "wallet", labelKey: "customer.profile.wallet", Icon: Wallet },
  { page: "notifications", labelKey: "customer.profile.notifications", Icon: Bell },
  { page: "legal", labelKey: "customer.profile.legal", Icon: Info },
];

function isHomeCategory(value: string): value is HomeCategory {
  return HOME_CATEGORIES.some((category) => category.id === value);
}

/** Translated names of what a store is and of the rubros it sells in, for multi-rubro search. */
function getStoreCategoryLabels(store: Store, t: (key: string) => string): string[] {
  const labels = store.categories.filter(isHomeCategory).map((category) => t(`customer.categories.${category}`));
  return store.type ? [t(`storeTypes.${store.type}`), ...labels] : labels;
}

/** How many own stores Home shows at most. */
const NEW_STORES = 4;

function matchesSearch(
  store: Store,
  query: string,
  products: readonly { storeId: string; name: string }[],
  categoryLabels: readonly string[] = [],
  tagline = store.tagline,
): boolean {
  const search = query.trim().toLocaleLowerCase();
  if (!search) return true;
  return (
    [store.name, store.category, store.tagline, tagline, ...categoryLabels].some((value) =>
      value.toLocaleLowerCase().includes(search),
    ) ||
    products.some(
      (product) =>
        product.storeId === store.id &&
        product.name.toLocaleLowerCase().includes(search),
    )
  );
}

function matchesSuperCategory(store: Store, category: SuperCategory): boolean {
  if (category === "all") return true;
  // Multi-rubro: the same store categories as the home tiles.
  if (category === "supermarkets") return storeHasCategory(store, "supermarket");
  if (category === "fruits") return storeHasCategory(store, "greengrocer");
  if (category === "drinks") return storeHasCategory(store, "drinks");
  return store.id === "cornerrx" || store.id === "sparkgear" || store.type === "kiosk";
}

/** A paid order takes a moment to reach this phone; after this, the list of orders. */
const LANDING_MS = 6_000;

export function CustomerView() {
  const {
    cart,
    cartCount,
    orders,
    balance,
    omni,
    getOmniBalance,
    setQty,
    topUp,
    setRole,
    cancelOrder,
    createCourierOrder,
    refusedErrandId,
    dismissRefusedErrand,
    requestCourierQuote,
    createSupportTicket,
    supportTickets,
    redeemOmniTokens,
    realPiPayments,
    ready: cartLoaded,
    retryCloudSync,
    mainnetExploring,
  } = useOmnidrop();
  // Demo: one customer per browser, so every customer ticket here is theirs.
  const customerTickets = supportTickets.filter((ticket) => ticket.source === "customer");
  const { user } = usePiAuth();
  const { t } = useTranslation();
  const { config, ready: configReady, isActorActive } = usePlatformConfig();
  const {
    stores,
    ownStores,
    products,
    promotions,
    getStoreDetails,
    getApprovedPromotions,
    isStorePaused,
    getLivePlacementStoreIds,
    getLivePlacements,
    getProductImage,
  } = useMerchantOperations();
  // NAV-3: what is open comes from the navigation stack, so Android Back, the
  // back button and × all close the same thing. Home is the root (not listed).
  const nav = useOmniNavigation();
  const pages = nav.screens.filter((screen) => !CUSTOMER_OVERLAYS.includes(screen));
  const page = pages[pages.length - 1] ?? "home";
  const tab =
    [...pages]
      .reverse()
      .map((screen) => CUSTOMER_TABS.find(({ id }) => id === screen.split("/")[0])?.id)
      .find((id) => id !== undefined) ?? "home";
  const orderFilter: OrderFilter =
    page === "orders/delivered" ? "delivered" : page === "orders/cancelled" ? "cancelled" : "active";
  const profilePage = page.startsWith("profile/") ? (page.slice("profile/".length) as ProfilePage) : null;
  usePageScroll(pages);
  const [openedStore, setOpenedStore] = useState<Store | null>(null);
  const activeStore = page === "store" ? openedStore : null;
  /** Taps on "Request" in Mainnet, where R6 allows no mandado. */
  const [mainnetAttempts, setMainnetAttempts] = useState(0);
  const [justPlaced, setJustPlaced] = useState<"store" | "errand" | null>(null);
  const [homeQuery, setHomeQuery] = useState("");
  const [superQuery, setSuperQuery] = useState("");
  const [superCategory, setSuperCategory] = useState<SuperCategory>("all");
  const [homeCategory, setHomeCategory] = useState<HomeCategory | null>(null);
  // P1-6: the pilot and Mainnet start without an address; only the demo has one ready.
  const realAccount = realPiPayments || mainnetExploring;
  const [deliveryAddress, setDeliveryAddress] = useState(realAccount ? "" : DEFAULT_ADDRESS);
  const [places, setPlaces] = useState<Partial<Record<PlaceTarget, ConfirmedPlace>>>({ delivery: DEFAULT_PLACE });
  /** Which address the map is open for. */
  const [mapTarget, setMapTarget] = useState<PlaceTarget>("delivery");
  const [selectedPromotionId, setSelectedPromotionId] = useState<string | null>(null);
  // "auto": applied by the cart itself; "manual": chosen by the customer (carousel, list or cart).
  const [promotionSource, setPromotionSource] = useState<"auto" | "manual">("manual");
  // Stores in the cart when the customer tapped "Remove": no auto-apply for that same cart.
  const [promotionDismissedFor, setPromotionDismissedFor] = useState<string | null>(null);
  const [courierPickupAddress, setCourierPickupAddress] = useState("");
  const [courierDropoffAddress, setCourierDropoffAddress] = useState("");
  const [courierDescription, setCourierDescription] = useState("");
  /** Waiting for the server quote of the mandado (Bloque 5). */
  const [courierQuoting, setCourierQuoting] = useState(false);
  const [courierError, setCourierError] = useState<string | null>(null);
  const [supportIssue, setSupportIssue] = useState<CustomerHelpIssue | null>(null);
  const [supportOrderId, setSupportOrderId] = useState("");
  const [supportMessage, setSupportMessage] = useState<string | null>(null);
  const [orderActionMessage, setOrderActionMessage] = useState<string | null>(null);
  const [omniMessage, setOmniMessage] = useState<string | null>(null);
  const [referralMessage, setReferralMessage] = useState<string | null>(null);
  const [socialMessage, setSocialMessage] = useState<string | null>(null);
  const [favorites, setFavorites] = useState<string[]>([]);
  const [notificationsEnabled, setNotificationsEnabled] = useState(true);
  const [phoneDialCode, setPhoneDialCode] = useState<DialCode>(ACTIVE_CITY.dialCode);
  const [phoneNumber, setPhoneNumber] = useState("");
  const [preferencesReady, setPreferencesReady] = useState(false);
  const [storageError, setStorageError] = useState(false);

  const myOrders = orders.filter((order) => order.mine);
  const activeOrders = myOrders.filter((order) => order.status !== "delivered" && order.status !== "cancelled");
  /** The order of the tracking screen; right after ordering, the only one there is. */
  const [trackedId, setTrackedId] = useState<string | null>(null);
  const tracked =
    page === "orders/track" ? myOrders.find((order) => order.id === trackedId) ?? activeOrders[0] : undefined;
  // From then on it is that one: the screen stays when it is delivered.
  useEffect(() => {
    if (tracked) setTrackedId(tracked.id);
  }, [tracked?.id]);
  /** F6.3: "" no phone, null typed but invalid (the order is not sent). */
  const customerPhone = !phoneNumber.trim()
    ? ""
    : isValidPhone(phoneNumber)
      ? formatPhone(phoneDialCode, phoneNumber)
      : null;
  // Cart promotions created by paid placements count only while the campaign is live.
  const liveOfferPromotionIds = new Set(
    (["hero", "category", "promos"] as const).flatMap((slot) =>
      getLivePlacements(slot).flatMap((request) => (request.offer?.promotionId ? [request.offer.promotionId] : [])),
    ),
  );
  const approvedPromotions = getApprovedPromotions().filter(
    (promotion) =>
      isActorActive(promotion.storeId) &&
      getStoreDetails(promotion.storeId) !== undefined &&
      (!promotion.id.startsWith(PLACEMENT_OFFER_PROMOTION_PREFIX) || liveOfferPromotionIds.has(promotion.id)),
  );
  /** Purchase that a free-delivery promotion of this store needs: its commission pays the rider. */
  function freeDeliveryFrom(storeId: string): number {
    const store = getStoreDetails(storeId);
    const fee = (store && getStoreDelivery(store)?.fee) ?? config.riderBaseFeePi;
    return freeDeliveryMinimumPi(fee, config.platformCommissionPercent);
  }
  const freeDeliveryLabel = (storeId: string) =>
    `${t("customer.promotions.freeDelivery")} ≥ π ${formatPi(freeDeliveryFrom(storeId))}`;
  /** Real offer badge of a paid placement ("20% OFF" or "Envío gratis"). */
  function placementOfferLabel(offer: PlacementOffer | undefined, storeId: string): string | null {
    if (!offer) return null;
    return offer.kind === "discount"
      ? t("common.percentOff").replace("{pct}", String(offer.discountPercent))
      : freeDeliveryLabel(storeId);
  }
  /** Best approved promotion of a store, shown as a badge on its card. */
  function storePromotionBadge(storeId: string): string | null {
    const storePromotions = approvedPromotions.filter((promotion) => promotion.storeId === storeId);
    const best =
      [...storePromotions]
        .filter((promotion) => promotion.kind === "discount")
        .sort((a, b) => (b.discountPercent ?? 0) - (a.discountPercent ?? 0))[0] ??
      storePromotions.find((promotion) => promotion.kind === "free_delivery");
    if (!best) return null;
    const label =
      best.kind === "discount"
        ? t("common.percentOff").replace("{pct}", String(best.discountPercent))
        : freeDeliveryLabel(storeId);
    return best.targetProductName ? `${label} · ${best.targetProductName}` : label;
  }
  const selectedPromotion = approvedPromotions.find(
    (promotion) => promotion.id === selectedPromotionId,
  ) ?? null;
  const activeStores = stores.flatMap((baseStore) => {
    const store = getStoreDetails(baseStore.id);
    return store && isActorActive(store.id) ? [store] : [];
  });
  const cartSubtotal = Object.entries(cart).reduce(
    (sum, [id, qty]) => sum + (getProduct(id, products)?.price ?? 0) * qty,
    0,
  );
  const addresses: Record<PlaceTarget, string> = {
    delivery: deliveryAddress,
    pickup: courierPickupAddress,
    dropoff: courierDropoffAddress,
  };
  const confirmedPoint = (target: PlaceTarget) => {
    // The demo address never counts as confirmed in the pilot.
    if (realAccount && addresses[target].trim() === DEFAULT_ADDRESS) return null;
    return pointFor(addresses[target], places[target] ?? null);
  };
  // Etapa 2B: the cart put together in the app, paid in Pi Browser.
  /** Its orders, paid in Pi Browser: the logo stays until they are here, and then their tracking opens. */
  const [landing, setLanding] = useState<string[] | null>(null);
  const handoff = useCheckoutHandoff({
    uid: realAccount ? (user?.uid ?? null) : null,
    // Only once the saved cart is here: a paid purchase is taken out of it.
    account: realPiPayments && cartLoaded ? (user?.uid ?? null) : null,
    onPaid: (items, orderIds) => {
      // What was paid leaves the app's cart, once; what was added later stays.
      for (const { productId, qty } of items) setQty(productId, Math.max(0, (cart[productId] ?? 0) - qty));
      // Someone who went on with something else keeps it: the notice says it is paid.
      if (handoff.crossing === null && nav.top !== "cart") return;
      setLanding(orderIds);
      retryCloudSync();
    },
  });
  const orderUpdate = (order: Order) =>
    t("customer.profile.orderUpdate").replace("{id}", order.id).replace("{status}", t(`status.${order.status}`));
  // v1.5.1: in the OmniDrop app, the phone itself rings while it is locked or another app is in front.
  const phoneRings = usePhoneAlarm({
    session: realAccount && preferencesReady,
    sound: notificationsEnabled,
    listen: activeOrders.length + (handoff.intent ? 1 : 0),
  });
  // F6.3: the doorbell for what the rider writes (also "Estoy en la puerta" and the WhatsApp notice) and for a
  // cancellation by someone else.
  useNewItemAlert(
    myOrders.flatMap((order) => orderNews(order, user?.username).map(({ id }) => id)),
    preferencesReady && notificationsEnabled,
    (ids) => {
      if (phoneRings && document.hidden) return;
      playDoorbellAlert();
      const changed = myOrders.filter((order) => ids.some((id) => id.startsWith(`${order.id}:`)));
      void showSystemNotice(t("customer.profile.notifications"), changed.map(orderUpdate).join("\n"));
    },
  );
  const landed = landing !== null && landing.every((id) => myOrders.some((order) => order.id === id));
  useEffect(() => {
    if (!landing) return;
    const land = () => {
      const one = landed && landing.length === 1;
      // The tracking says it better than the notice. Without the order here yet, the notice stays.
      if (landed && landing.length > 0) {
        handoff.dismiss();
        setJustPlaced("store");
      }
      setOrderActionMessage(null);
      setTrackedId(one ? landing[0] : null);
      nav.reset("orders");
      if (one) nav.open("orders/track");
      setLanding(null);
    };
    if (landed) return land();
    const timer = window.setTimeout(land, LANDING_MS);
    return () => window.clearTimeout(timer);
  }, [landing, landed]);
  const crossing = handoff.crossing !== null || landing !== null;
  // In Pi Browser that purchase is all there is: a payment screen instead of the store.
  // PiNet may drop the mark of the address, so a pending purchase opens it too.
  const [arriving, setArriving] = useState(
    () => typeof window !== "undefined" && !isNativeApp() && new URLSearchParams(window.location.search).has(HANDOFF_PARAM),
  );
  /** The purchase stays on the screen while it is paid, whatever the server says meanwhile. */
  const [reviewing, setReviewing] = useState<(PendingPurchase & { appVersion?: string }) | null>(null);
  const [handoffEnd, setHandoffEnd] = useState<{ message: string; canReturn: boolean } | null>(null);
  const cartOpen = nav.top === "cart";
  useEffect(() => {
    const { intent, native } = handoff;
    // A cart of Pi Browser that is open (maybe being paid) is not interrupted.
    if (native || !intent?.selection || handoffEnd || (cartOpen && !reviewing)) return;
    setReviewing({ id: intent.id, version: intent.version, selection: intent.selection, appVersion: intent.appVersion });
  }, [handoff.intent, handoffEnd, cartOpen]);
  useEffect(() => {
    if (!arriving || !handoff.checked) return;
    setArriving(false);
    const url = new URL(window.location.href);
    url.searchParams.delete(HANDOFF_PARAM);
    window.history.replaceState(window.history.state, "", url);
  }, [arriving, handoff.checked]);
  const lookingForPurchase = arriving && realPiPayments && !reviewing;
  useBrandReady(!lookingForPurchase);
  const endHandoff = (message: string) => {
    handoff.dismiss();
    setHandoffEnd({ message, canReturn: canReturnToApp(reviewing?.appVersion) });
    setReviewing(null);
  };
  const handoffNotice = (className?: string) => (
    <CheckoutHandoffNotice
      className={className}
      handoff={handoff}
      onOrders={() => {
        handoff.dismiss();
        nav.reset("orders");
      }}
    />
  );
  const deliveryPoint = confirmedPoint("delivery");
  const courierPickupPoint = confirmedPoint("pickup");
  const courierDropoffPoint = confirmedPoint("dropoff");
  // Per store: fee and total delivery estimate to the confirmed point, or null without one.
  const getStoreDelivery = (store: Store) => {
    if (!deliveryPoint) return null;
    const estimate = getDeliveryEstimate(store, "bike", deliveryPoint);
    return { estimate, fee: calculateRiderFee(estimate.distanceKm, config) };
  };

  // --- Automatic promotions for the stores in the cart (any section, any store) ---
  const cartStoreSubtotals = new Map<string, number>();
  for (const [productId, qty] of Object.entries(cart)) {
    const product = getProduct(productId, products);
    if (!product || qty <= 0) continue;
    cartStoreSubtotals.set(
      product.storeId,
      (cartStoreSubtotals.get(product.storeId) ?? 0) + product.price * qty,
    );
  }
  const cartStoreKey = [...cartStoreSubtotals.keys()].sort().join("|");
  /** Estimated saving with the current cart: % of that store's items, or its delivery fee. */
  const estimatePromotionSaving = (promotion: MerchantPromotion) => {
    const storeSubtotal = cartStoreSubtotals.get(promotion.storeId);
    if (storeSubtotal === undefined) return 0;
    if (promotion.kind === "discount") {
      // A promotion on one product only counts that product's units.
      const base = promotion.targetProductId
        ? (getProduct(promotion.targetProductId, products)?.price ?? 0) * (cart[promotion.targetProductId] ?? 0)
        : storeSubtotal;
      return (base * (promotion.discountPercent ?? 0)) / 100;
    }
    if (roundPi(storeSubtotal) < freeDeliveryFrom(promotion.storeId)) return 0;
    const store = getStoreDetails(promotion.storeId);
    return (store && getStoreDelivery(store)?.fee) ?? 0;
  };
  // Approved promotions of stores in the cart, best saving first.
  const cartPromotions = approvedPromotions
    .filter(
      (promotion) =>
        cartStoreSubtotals.has(promotion.storeId) && !isStorePaused(promotion.storeId),
    )
    .sort((a, b) => estimatePromotionSaving(b) - estimatePromotionSaving(a));
  const bestCartPromotionId = cartPromotions[0]?.id ?? null;
  const selectedStoreInCart =
    selectedPromotion !== null && cartStoreSubtotals.has(selectedPromotion.storeId);
  const hasSelectedPromotion = selectedPromotion !== null;

  useEffect(() => {
    if (cartStoreKey === "") {
      // Empty cart: forget the "Remove" choice and drop an auto-applied promotion.
      setPromotionDismissedFor(null);
      if (promotionSource === "auto" && selectedPromotionId !== null) setSelectedPromotionId(null);
      return;
    }
    // Keep the customer choice; keep an auto choice while it is still the best one.
    if (hasSelectedPromotion && promotionSource === "manual") return;
    if (hasSelectedPromotion && selectedStoreInCart && selectedPromotionId === bestCartPromotionId) {
      return;
    }
    if (promotionDismissedFor === cartStoreKey) {
      if (promotionSource === "auto" && selectedPromotionId !== null) setSelectedPromotionId(null);
      return;
    }
    if (bestCartPromotionId !== selectedPromotionId) {
      setSelectedPromotionId(bestCartPromotionId);
      setPromotionSource("auto");
    }
  }, [
    bestCartPromotionId,
    cartStoreKey,
    hasSelectedPromotion,
    promotionDismissedFor,
    promotionSource,
    selectedPromotionId,
    selectedStoreInCart,
  ]);

  /** Customer picks a promotion (carousel, promotions list or cart). */
  function choosePromotion(promotionId: string) {
    setSelectedPromotionId(promotionId);
    setPromotionSource("manual");
  }
  const username = user?.username ?? "demo";
  const customerOmniBalance = getOmniBalance("customer");
  const freeDeliveryCoupons = omni.benefits.customer?.freeDeliveryCoupons ?? 0;
  const courierDistanceKm =
    courierPickupPoint && courierDropoffPoint ? distanceBetweenKm(courierPickupPoint, courierDropoffPoint) : null;
  const courierFee = courierDistanceKm === null ? 0 : calculateRiderFee(courierDistanceKm, config);
  // $OMNI the customer earns when this errand is delivered, from the same rule that
  // credits it (calculateOmniTokenRewards): +10 for an errand (+5 for store orders).
  // R5: with real payments the coupon is not used (the server charges the fee).
  const courierCouponUsed = !realPiPayments && freeDeliveryCoupons > 0;
  const courierOmniReward = calculateOmniTokenRewards({
    id: "courier-preview",
    storeId: "courier",
    customer: username,
    address: "",
    items: "",
    total: courierCouponUsed ? 0 : courierFee,
    status: "delivered",
    claimed: false,
    mine: true,
    createdAt: 0,
    isCourier: true,
    ...(courierCouponUsed ? { freeDelivery: true } : {}),
  }).customer;

  useEffect(() => {
    try {
      const savedAddress = window.localStorage.getItem(ADDRESS_KEY);
      if (savedAddress?.trim()) {
        const normalizedAddress =
          savedAddress === "56 Birch Avenue" ||
          savedAddress === "Your saved address"
            ? DEFAULT_ADDRESS
            : savedAddress;
        setDeliveryAddress(realAccount && normalizedAddress === DEFAULT_ADDRESS ? "" : normalizedAddress);
      }
      const savedPlace = readSavedPlace();
      if (savedPlace) setPlaces((current) => ({ ...current, delivery: savedPlace }));

      const savedFavorites = window.localStorage.getItem(FAVORITES_KEY);
      if (savedFavorites) {
        const parsed: unknown = JSON.parse(savedFavorites);
        if (!Array.isArray(parsed)) {
          throw new Error("Saved customer favorites are not a list.");
        }
        setFavorites(
          parsed.filter(
            (id): id is string =>
              typeof id === "string" && isStoreId(id),
          ),
        );
      }

      const savedNotifications = window.localStorage.getItem(NOTIFICATIONS_KEY);
      if (savedNotifications !== null) {
        setNotificationsEnabled(savedNotifications === "true");
      }

      const savedPhone = window.localStorage.getItem(PHONE_KEY);
      const savedDial = DIAL_CODES.find(({ code }) => savedPhone?.startsWith(`${code} `));
      if (savedPhone && savedDial) {
        setPhoneDialCode(savedDial.code);
        setPhoneNumber(savedPhone.slice(savedDial.code.length + 1));
      }
    } catch (error) {
      console.error("Could not load customer preferences:", error);
      setStorageError(true);
    } finally {
      setPreferencesReady(true);
    }
  }, []);

  useEffect(() => {
    if (!preferencesReady) return;
    try {
      window.localStorage.setItem(ADDRESS_KEY, deliveryAddress);
      window.localStorage.setItem(POINT_KEY, JSON.stringify(places.delivery ?? null));
      window.localStorage.setItem(FAVORITES_KEY, JSON.stringify(favorites));
      window.localStorage.setItem(NOTIFICATIONS_KEY, String(notificationsEnabled));
      // F6.3: an invalid phone being typed is not saved.
      if (customerPhone !== null) window.localStorage.setItem(PHONE_KEY, customerPhone);
      setStorageError(false);
    } catch (error) {
      console.error("Could not save customer preferences:", error);
      setStorageError(true);
    }
  }, [customerPhone, deliveryAddress, favorites, notificationsEnabled, places.delivery, preferencesReady]);

  /** Opens the map for an address, or shows that its exact point is confirmed. */
  function renderPointField(target: PlaceTarget) {
    const confirmed = confirmedPoint(target) !== null;
    const typed = addresses[target].trim() !== "";
    return (
      <div className="flex flex-col gap-1">
        <Button
          type="button"
          variant="outline"
          disabled={!typed}
          onClick={() => {
            setMapTarget(target);
            nav.open("map");
          }}
          className={`h-auto min-h-11 w-full whitespace-normal font-semibold ${
            confirmed ? "border-pi-violet-700/40 text-pi-violet-700" : "border-pi-gold-400 bg-pi-gold-100 text-pi-violet-900"
          }`}
        >
          {confirmed ? <Check className="size-4" aria-hidden="true" /> : <MapPin className="size-4" aria-hidden="true" />}
          {t(confirmed ? "customer.point.confirmed" : "customer.point.mark")}
        </Button>
        {!confirmed && <span className="text-xs text-muted-foreground">{t("customer.point.required")}</span>}
      </div>
    );
  }

  /** F6.3: optional phone for the rider, shared by the cart and Mandados. */
  const phoneField = (
    <div className="flex flex-col gap-1">
      <PhoneField
        label={t("ui.customerView.phoneWhatsAppForTheRiderOptional")}
        dialLabel={t("ui.customerView.countryPrefix")}
        dialCode={phoneDialCode}
        onDialCodeChange={setPhoneDialCode}
        value={phoneNumber}
        onChange={setPhoneNumber}
        required={false}
        placeholder={t("customer.phoneExample", { number: "223 555 1234" })}
      />
      <span className={`text-xs ${customerPhone === null ? "font-semibold text-destructive" : "text-muted-foreground"}`}>
        {customerPhone === null
          ? t("ui.customerView.onlyTheNumber6To12Digits")
          : t("ui.customerView.onlyTheRiderCarryingYourOrderSees")}
      </span>
    </div>
  );

  function chooseTab(nextTab: CustomerTab) {
    nav.reset(nextTab === "home" ? null : nextTab);
    if (nextTab === "orders") setJustPlaced(null);
  }

  /** Just ordered: its tracking at once, or the list when there is more than one to follow. */
  function showPlaced(kind: "store" | "errand", placed: number) {
    setJustPlaced(kind);
    setOrderActionMessage(null);
    setTrackedId(null);
    nav.reset("orders");
    if (activeOrders.length + placed === 1) nav.open("orders/track");
  }

  function openTracking(order: Order) {
    setOrderActionMessage(null);
    setTrackedId(order.id);
    nav.open("orders/track");
  }

  function openProfilePage(page: ProfilePage) {
    nav.open(`profile/${page}`);
  }

  function openStore(store: Store) {
    setOpenedStore(store);
    nav.open("store");
  }

  function openErrands() {
    setCourierError(null);
    nav.open("errands");
  }

  // Leaving the category or the search (any way of going back) clears it.
  const browsing = nav.screens.includes("browse");
  const wasBrowsing = useRef(false);
  useEffect(() => {
    if (wasBrowsing.current && !browsing) {
      setHomeCategory(null);
      setHomeQuery("");
    }
    wasBrowsing.current = browsing;
  }, [browsing]);

  // Android Back on Home asks before leaving OmniDrop with an order on its way.
  const { setExitGuard } = nav;
  const orderInProgress = activeOrders.length > 0;
  useEffect(() => setExitGuard(orderInProgress), [orderInProgress, setExitGuard]);

  function toggleFavorite(storeId: string) {
    setFavorites((current) =>
      current.includes(storeId)
        ? current.filter((id) => id !== storeId)
        : [...current, storeId],
    );
  }

  function addOrderAgain(order: Order) {
    if (!isActorActive(order.storeId) || isStorePaused(order.storeId)) return;
    for (const line of decodeItems(order.items, products)) {
      setQty(line.productId, (cart[line.productId] ?? 0) + line.qty);
    }
  }

  function cancelCustomerOrder(order: Order) {
    const result = cancelOrder(
      order.id,
      "ui.customerView.cancelledByCustomer",
      `@${username}`,
      true,
    );
    setOrderActionMessage(
      result.ok
        ? cancelledNotice(order, t)
        : t("customer.orders.cancelFailed"),
    );
    if (result.ok) nav.close("orders/track");
  }

  function submitCustomerHelp() {
    if (!supportIssue) return;
    const selectedIssue = CUSTOMER_HELP_ISSUES.find(
      (issue) => issue.id === supportIssue,
    );
    if (!selectedIssue) return;
    const result = createSupportTicket({
      source: "customer",
      category: selectedIssue.category,
      issue: selectedIssue.issue,
      details: selectedIssue.protocol,
      ...(supportOrderId ? { orderId: supportOrderId } : {}),
    });
    setSupportMessage(
      result.ok
        ? t("customer.help.ticketCreated").replace(
            "{id}",
            result.ticketId ?? "",
          )
        : t("customer.help.ticketFailed"),
    );
    if (result.ok) nav.close("profile/help/issue");
  }

  async function submitCourierOrder() {
    if (mainnetExploring) return setMainnetAttempts((count) => count + 1);
    if (courierQuoting) return;
    if (!configReady) {
      setCourierError(t("customer.courier.configLoading"));
      return;
    }
    if (
      !courierPickupAddress.trim() ||
      !courierDropoffAddress.trim() ||
      !courierDescription.trim()
    ) {
      setCourierError(t("customer.courier.invalid"));
      return;
    }
    if (!courierPickupPoint || !courierDropoffPoint) {
      setCourierError(t("customer.point.required"));
      return;
    }
    const points = { pickupCoordinates: courierPickupPoint, deliveryCoordinates: courierDropoffPoint };
    if (customerPhone === null) {
      setCourierError(
        t("ui.customerView.checkThePhoneOnlyTheNumber6"),
      );
      return;
    }
    // Bloque 5: with cloud sync the server prices the mandado (distance between
    // both points, 15-minute Rate Lock); in the demo without it, the local fee stays.
    setCourierQuoting(true);
    nav.setHold("errands", "block"); // Not closed halfway: the order would still be created.
    let quote: Awaited<ReturnType<typeof requestCourierQuote>>;
    try {
      quote = await requestCourierQuote(points);
    } finally {
      setCourierQuoting(false);
      nav.setHold("errands", null);
    }
    // In the pilot the server never registers a mandado without its quote.
    if (quote.status === "rejected" || (realPiPayments && quote.status !== "ok")) {
      setCourierError(t("ui.cartSheet.theServerCouldNotQuoteTheOrder"));
      return;
    }
    const result = createCourierOrder({
      pickupAddress: courierPickupAddress.trim(),
      dropoffAddress: courierDropoffAddress.trim(),
      description: courierDescription.trim(),
      ...points,
      feePi: quote.status === "ok" ? quote.totalPi : courierFee,
      ...(quote.status === "ok" ? { quoteId: quote.quoteId } : {}),
      ...(customerPhone ? { customerPhone } : {}),
    });
    if (!result.ok) {
      setCourierError(t("customer.courier.failed"));
      return;
    }
    setCourierError(null);
    showPlaced("errand", 1);
  }

  async function copyReferralLink() {
    try {
      if (!navigator.clipboard?.writeText) {
        throw new Error("Clipboard access is unavailable.");
      }
      await navigator.clipboard.writeText(PINET_URL);
      setReferralMessage(t("ui.riderHubSheets.copied"));
    } catch (error) {
      console.error("Could not copy the PiNet link:", error);
      setReferralMessage(t("customer.profile.referralCopyFailed"));
    }
  }

  function redeemCustomerCoupon() {
    const result = redeemOmniTokens({
      roleKey: "customer",
      amount: 15,
      rewardType: "free_delivery",
      label: "ui.customerView.freeDeliveryCoupon",
    });
    setOmniMessage(t(result.ok ? "customer.profile.couponRedeemed" : "customer.profile.couponRedeemFailed"));
  }

  async function shareReview(order: Order) {
    const shareText =
      t("ui.customerView.myOrderValue1ArrivedWithOmniDropShare", { value1: order.id });
    try {
      if (navigator.share) {
        await navigator.share({
          title: "OmniDrop",
          text: shareText,
          url: "https://firesideforum.com",
        });
      } else if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(shareText);
      } else {
        throw new Error("Sharing is unavailable in this browser.");
      }
      setSocialMessage(t("customer.orders.reviewShared"));
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      console.error("Could not share the customer review:", error);
      setSocialMessage(t("customer.orders.reviewShareFailed"));
    }
  }

  // Right-to-left pages count scrollLeft from 0 down to negative numbers. The
  // carousel works with the distance from its first card in both directions.
  const railSign = (rail: HTMLElement) => (getComputedStyle(rail).direction === "rtl" ? -1 : 1);

  // Promo carousel: gentle auto-advance every 4.5 s, paused for 8 s after a
  // touch and off when the user prefers reduced motion.
  const promoRailRef = useRef<HTMLUListElement | null>(null);
  const promoRailPausedUntil = useRef(0);
  useEffect(() => {
    if (typeof window === "undefined") return;
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    const intervalId = window.setInterval(() => {
      const rail = promoRailRef.current;
      if (!rail || Date.now() < promoRailPausedUntil.current) return;
      const card = rail.querySelector("li");
      const step = card ? card.getBoundingClientRect().width + 12 : rail.clientWidth * 0.8;
      const position = Math.abs(rail.scrollLeft);
      const atEnd = position + rail.clientWidth >= rail.scrollWidth - 8;
      rail.scrollTo({ left: atEnd ? 0 : railSign(rail) * (position + step), behavior: "smooth" });
    }, 4500);
    return () => window.clearInterval(intervalId);
  }, []);

  // Mouse drag-to-scroll on the promo carousel (touch keeps native scrolling).
  // A press that moves more than 6 px is a drag: the click on release is
  // swallowed so a promo does not open by accident.
  const promoDrag = useRef<{ pointerId: number; startX: number; startScroll: number; moved: boolean } | null>(null);
  const promoSuppressClick = useRef(false);

  function promoCardStep(rail: HTMLUListElement): number {
    const card = rail.querySelector("li");
    return card ? card.getBoundingClientRect().width + 12 : rail.clientWidth * 0.8;
  }

  /** Arrow buttons: one card back or forward, wrapping at the ends. */
  function scrollPromoRail(direction: -1 | 1) {
    const rail = promoRailRef.current;
    if (!rail) return;
    promoRailPausedUntil.current = Date.now() + 8000;
    const maxScroll = rail.scrollWidth - rail.clientWidth;
    const position = Math.abs(rail.scrollLeft);
    let next = Math.max(0, position + direction * promoCardStep(rail));
    if (direction === 1 && position >= maxScroll - 8) next = 0;
    if (direction === -1 && position <= 8) next = maxScroll;
    rail.scrollTo({ left: railSign(rail) * next, behavior: "smooth" });
  }

  function handlePromoPointerDown(event: ReactPointerEvent<HTMLUListElement>) {
    promoRailPausedUntil.current = Date.now() + 8000;
    promoSuppressClick.current = false;
    if (event.pointerType !== "mouse" || event.button !== 0) return;
    promoDrag.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startScroll: event.currentTarget.scrollLeft,
      moved: false,
    };
  }

  function handlePromoPointerMove(event: ReactPointerEvent<HTMLUListElement>) {
    const drag = promoDrag.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const rail = event.currentTarget;
    const deltaX = event.clientX - drag.startX;
    if (!drag.moved) {
      if (Math.abs(deltaX) < 6) return;
      drag.moved = true;
      // Capture only once it is a real drag, so a plain click still reaches the card.
      rail.setPointerCapture(event.pointerId);
      rail.style.scrollSnapType = "none";
      rail.style.scrollBehavior = "auto";
      rail.style.cursor = "grabbing";
    }
    promoRailPausedUntil.current = Date.now() + 8000;
    rail.scrollLeft = drag.startScroll - deltaX;
  }

  function handlePromoPointerEnd(event: ReactPointerEvent<HTMLUListElement>) {
    const drag = promoDrag.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    promoDrag.current = null;
    if (!drag.moved) return;
    promoSuppressClick.current = true;
    const rail = event.currentTarget;
    if (rail.hasPointerCapture(event.pointerId)) rail.releasePointerCapture(event.pointerId);
    rail.style.cursor = "";
    rail.style.scrollBehavior = "";
    // Settle on the nearest card (same point CSS snap-start uses), then give
    // snapping back to CSS.
    const sign = railSign(rail);
    const railBox = rail.getBoundingClientRect();
    const maxScroll = rail.scrollWidth - rail.clientWidth;
    let target = rail.scrollLeft;
    let bestDistance = Number.POSITIVE_INFINITY;
    rail.querySelectorAll("li").forEach((card) => {
      const box = card.getBoundingClientRect();
      const offset = sign === 1 ? box.left - railBox.left : railBox.right - box.right;
      const left = sign * Math.min(maxScroll, Math.max(0, Math.abs(rail.scrollLeft) + offset));
      const distance = Math.abs(left - rail.scrollLeft);
      if (distance < bestDistance) {
        bestDistance = distance;
        target = left;
      }
    });
    rail.scrollTo({ left: target, behavior: "smooth" });
    window.setTimeout(() => {
      rail.style.scrollSnapType = "";
    }, 400);
  }

  /** Full-bleed photo card with a floating refined-gold badge. */
  function renderPromoCard({
    photo,
    theme,
    badge,
    title,
    subtitle,
    onClick,
    disabled = false,
    pulse = false,
    tag,
    src,
  }: {
    photo: string;
    theme: CategoryTheme;
    badge: string;
    title: string;
    subtitle: string;
    onClick: () => void;
    disabled?: boolean;
    pulse?: boolean;
    /** Small corner tag, e.g. "Destacado" for paid placements. */
    tag?: string;
    /** Direct photo (the merchant's own product photo), over `photo`. */
    src?: string;
  }) {
    return (
      <button
        type="button"
        onClick={onClick}
        disabled={disabled}
        className="group relative block aspect-[2/1] w-full overflow-hidden rounded-3xl text-left shadow-lg transition-transform active:scale-[0.98] disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-pi-gold-400"
      >
        <span className="absolute inset-0">
          <FoodPhoto
            photo={photo}
            src={src}
            theme={theme}
            width={720}
            height={360}
            className="size-full transition-transform duration-700 group-hover:scale-105"
            iconClassName="size-12"
          />
        </span>
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-linear-to-t from-pi-violet-900/90 via-pi-violet-900/25 to-transparent"
        />
        <span
          className={`absolute left-3 top-3 rounded-full border border-pi-gold-400 bg-pi-violet-900/85 px-2.5 py-0.5 text-xs font-extrabold text-pi-gold-400 shadow-md backdrop-blur ${
            pulse ? "motion-safe:animate-pulse" : ""
          }`}
        >
          {badge}
        </span>
        {tag && (
          <span className="absolute right-3 top-3 rounded-full bg-white/90 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-pi-violet-900 shadow-sm">
            {tag}
          </span>
        )}
        <span className="absolute inset-x-0 bottom-0 p-3">
          <span className="line-clamp-2 text-lg font-extrabold leading-tight text-white drop-shadow">{title}</span>
          <span className="mt-0.5 line-clamp-2 text-xs text-white/85">{subtitle}</span>
        </span>
      </button>
    );
  }

  /**
   * Home category photo tile. `layout` sets its span or size; the height of
   * the food tiles comes from the grid row, so all of them stay even.
   */
  function renderCategoryTile(
    { id, labelKey, theme }: (typeof HOME_CATEGORIES)[number],
    layout: string,
  ) {
    const look = CATEGORY_THEMES[theme];
    const wide = layout.includes("col-span-2") || layout.includes("w-full");
    return (
      <button
        key={id}
        type="button"
        onClick={() => openCategory(id)}
        className={`group relative overflow-hidden rounded-3xl border border-pi-gold-400/40 text-left shadow-md transition-transform active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-pi-violet-700 ${layout}`}
      >
        {/* Positioned wrapper: the photo fills the whole tile. */}
        <span className="absolute inset-0">
          <FoodPhoto
            photo={look.photo}
            theme={look}
            width={wide ? 900 : 480}
            height={wide ? 340 : 400}
            className="size-full transition-transform duration-500 group-hover:scale-105"
            iconClassName="size-10"
          />
        </span>
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-linear-to-t from-black/75 via-black/15 to-transparent"
        />
        <span className="absolute inset-x-0 bottom-0 flex items-end justify-between gap-2 p-3">
          <span className={`font-extrabold leading-tight text-white drop-shadow ${wide ? "text-xl" : "text-base"}`}>
            {t(labelKey)}
          </span>
          <span className="flex size-7 shrink-0 items-center justify-center rounded-full border border-pi-gold-400 bg-pi-violet-900/80 text-pi-gold-400">
            <ChevronRight className="size-4" aria-hidden="true" />
          </span>
        </span>
      </button>
    );
  }

  function openCategory(category: HomeCategory) {
    // Mandados is a flow, not a store list: open the existing errand form.
    if (category === "errands") {
      openErrands();
      return;
    }
    setHomeCategory(category);
    setHomeQuery("");
    nav.open("browse");
  }

  function renderStoreList(stores: Store[], showDeliveryFee = false) {
    if (stores.length === 0) {
      return (
        <Empty className="rounded-2xl border border-dashed border-border">
          <EmptyHeader>
            <EmptyTitle>{t("customer.browse.noStores")}</EmptyTitle>
            <EmptyDescription>{t("customer.browse.noStoresDesc")}</EmptyDescription>
          </EmptyHeader>
        </Empty>
      );
    }

    // Featured stores first ("Top de Categoría" placement live now, or the
    // $OMNI "featured store" reward); stores taking orders before paused/closed ones.
    const now = Date.now();
    const categoryTopIds = getLivePlacementStoreIds("category");
    const isStoreFeatured = (store: Store) =>
      categoryTopIds.includes(store.id) ||
      (omni.benefits[`merchant_${store.id}`]?.storeFeaturedUntil ?? 0) > now;
    const rank = (store: Store) => (isStorePaused(store.id) ? 2 : 0) + (isStoreFeatured(store) ? 0 : 1);
    const orderedStores = [...stores].sort((a, b) => rank(a) - rank(b));

    return (
      <ul className="flex flex-col gap-3">
        {orderedStores.map((store) => {
          const itemCount = products.filter((product) => product.storeId === store.id).length;
          const isFavorite = favorites.includes(store.id);
          const isFeatured = isStoreFeatured(store);
          const delivery = getStoreDelivery(store);
          const look = getStoreTheme(store.icon);
          return (
            <li
              key={store.id}
              className="overflow-hidden rounded-3xl border border-border bg-card shadow-sm"
            >
              {/* Cover photo with a soft violet overlay, badges and favorite. */}
              <div className="relative h-32">
                {/* FoodPhoto is relative: give it a positioned wrapper so it
                    fills the cover (an "absolute" class on it lost to "relative"). */}
                <span className="absolute inset-0">
                  <FoodPhoto
                    photo={getStoreCoverPhoto(store.id, store.icon)}
                    theme={look}
                    width={700}
                    height={320}
                    className="size-full"
                    iconClassName="size-10"
                  />
                </span>
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 bg-linear-to-t from-pi-violet-900/60 via-transparent to-pi-violet-900/20"
                />
                <span className="absolute left-3 top-3 flex flex-wrap items-center gap-1.5">
                  {storePromotionBadge(store.id) && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-pi-gold-400 px-2 py-0.5 text-[11px] font-extrabold text-pi-violet-900">
                      <TicketPercent className="size-3" aria-hidden="true" />
                      {storePromotionBadge(store.id)}
                    </span>
                  )}

                  {store.kycVerified && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-white/90 px-2 py-0.5 text-[11px] font-semibold text-pi-violet-700">
                      <BadgeCheck className="size-3" aria-hidden="true" />
                      {t("ui.customerView.kycVerified")}
                    </span>
                  )}
                </span>
                <button
                  type="button"
                  onClick={() => toggleFavorite(store.id)}
                  aria-label={
                    isFavorite
                      ? t("customer.profile.removeFavorite")
                      : t("customer.profile.addFavorite")
                  }
                  aria-pressed={isFavorite}
                  className="absolute bottom-2 right-3 flex size-9 items-center justify-center rounded-full bg-white/90 text-pi-violet-700 shadow-xs hover:bg-white focus-visible:outline-2 focus-visible:outline-pi-violet-700"
                >
                  <Heart
                    className="size-5"
                    fill={isFavorite ? "#154036" : "none"}
                    aria-hidden="true"
                  />
                </button>
              </div>
              <button
                type="button"
                onClick={() => openStore(store)}
                aria-label={t("customer.browse.openStore").replace("{name}", store.name)}
                className="flex w-full items-start gap-3 px-3 pb-3 pt-3 text-left focus-visible:outline-2 focus-visible:outline-pi-violet-700"
              >
                {/* Below the cover (no negative margin), so the photo never clips it. */}
                <StoreIcon icon={store.icon} className="size-14 rounded-2xl border-2 border-white shadow-sm" />
                <span className="flex min-w-0 flex-1 flex-col pt-0.5">
                  <span className="break-words text-base font-bold leading-tight text-pi-violet-900">{store.name}</span>
                  <span className="break-words text-sm text-muted-foreground">{storeTagline(store, t)}</span>
                  <span className="mt-2 flex flex-wrap items-center gap-1.5 text-xs font-semibold">
                    {STORE_RATINGS[store.id] && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-pi-gold-100 px-2 py-0.5 text-pi-gold-700">
                        <Star className="size-3.5 fill-current" aria-hidden="true" />
                        {STORE_RATINGS[store.id]}
                      </span>
                    )}
                    {delivery && (
                      <>
                        <span className="inline-flex items-center gap-1 rounded-full bg-secondary px-2 py-0.5 text-secondary-foreground">
                          <Clock className="size-3.5" aria-hidden="true" />
                          ~{delivery.estimate.totalMinutes} {t("rider.minuteUnit")}
                        </span>
                        <span className="inline-flex items-center gap-1 rounded-full bg-secondary px-2 py-0.5 text-secondary-foreground">
                          <MapPin className="size-3.5" aria-hidden="true" />
                          {formatKm(delivery.estimate.distanceKm)} km
                        </span>
                      </>
                    )}
                    {delivery && showDeliveryFee && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-pi-violet-100 px-2 py-0.5 text-pi-violet-700">
                        <Truck className="size-3.5" aria-hidden="true" />
                        <Price amount={delivery.fee} className="text-xs" />
                      </span>
                    )}
                    <span className="text-muted-foreground">
                      {t("customer.browse.items").replace("{count}", String(itemCount))}
                    </span>
                  </span>
                  <StoreStatus storeId={store.id} />
                </span>
                <ChevronRight className="mt-3 size-5 shrink-0 text-muted-foreground" aria-hidden="true" />
              </button>
            </li>
          );
        })}
      </ul>
    );
  }

  /** The newest own stores of the merchants: they are in the categories too, among the rest. */
  function renderNewStores() {
    const since = (store: Store) => ownStores[store.id]?.since ?? 0;
    const newest = activeStores.filter((store) => store.type).sort((a, b) => since(b) - since(a)).slice(0, NEW_STORES);
    if (newest.length === 0) return null;
    return (
      <section aria-labelledby="customer-new-stores" className="flex flex-col gap-2">
        <h2 id="customer-new-stores" className="text-lg font-extrabold leading-tight text-pi-violet-900">
          {t("customer.home.newStores")}
        </h2>
        <ul className="flex flex-col gap-2">
          {newest.map((store) => (
            <li key={store.id}>
              <button
                type="button"
                onClick={() => openStore(store)}
                className="flex w-full items-center gap-3 rounded-2xl border border-border bg-card p-3 text-start shadow-sm focus-visible:outline-2 focus-visible:outline-pi-violet-700"
              >
                <StoreIcon icon={store.icon} className="size-11 rounded-xl" />
                <span className="min-w-0 flex-1">
                  <span className="block font-bold leading-tight text-pi-violet-900 [overflow-wrap:anywhere]"><bdi>{store.name}</bdi></span>
                  <span className="block text-xs text-muted-foreground [overflow-wrap:anywhere]">
                    {t(`storeTypes.${store.type}`)}{store.tagline && <> · <bdi>{store.tagline}</bdi></>}
                  </span>
                  <StoreStatus storeId={store.id} />
                </span>
                <ChevronRight className="size-5 shrink-0 text-muted-foreground rtl:-scale-x-100" aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      </section>
    );
  }

  /** "Sección Promociones y Zona" placements live now, shown on top of Promociones. */
  function renderFeaturedPromoStores() {
    const featured = getLivePlacements("promos").flatMap((placement) => {
      const store = getStoreDetails(placement.storeId);
      return store && isActorActive(store.id) ? [{ ...store, offer: placement.offer, placementId: placement.id }] : [];
    });
    if (featured.length === 0) return null;
    return (
      <section aria-labelledby="customer-featured-promos" className="flex flex-col gap-2">
        <h3 id="customer-featured-promos" className="text-sm font-bold text-pi-violet-900">
          {t("ui.customerView.featuredStoresNearYou")}
        </h3>
        <ul className="flex flex-col gap-2">
          {featured.map((store) => (
            <li key={store.placementId}>
              <button
                type="button"
                disabled={isStorePaused(store.id)}
                onClick={() => openStore(store)}
                className="flex w-full items-center gap-3 rounded-2xl border border-pi-gold-400/70 bg-pi-gold-100 p-3 text-left disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-pi-violet-700"
              >
                <StoreIcon icon={store.icon} className="size-11 rounded-xl" />
                <span className="min-w-0 flex-1">
                  <span className="block break-words font-bold leading-tight text-pi-violet-900">
                    {store.offer?.targetProductName ?? store.name}
                  </span>
                  <span className="block break-words text-xs text-pi-violet-900/75">
                    {store.offer?.targetProductName ? store.name : store.offer?.text || storeTagline(store, t)}
                  </span>
                </span>
                <span className="flex shrink-0 flex-col items-end gap-1">
                  {placementOfferLabel(store.offer, store.id) && (
                    <span className="rounded-full bg-pi-gold-400 px-2 py-0.5 text-[11px] font-extrabold text-pi-violet-900">
                      {placementOfferLabel(store.offer, store.id)}
                    </span>
                  )}

                </span>
              </button>
            </li>
          ))}
        </ul>
      </section>
    );
  }

  function renderPromotions() {
    if (approvedPromotions.length === 0) {
      return (
        <Empty className="rounded-2xl border border-dashed border-border">
          <EmptyHeader>
            <EmptyTitle>{t("customer.promotions.noApproved")}</EmptyTitle>
            <EmptyDescription>{t("customer.promotions.noApprovedDescription")}</EmptyDescription>
          </EmptyHeader>
        </Empty>
      );
    }

    return (
      <ul className="flex flex-col gap-3">
        {approvedPromotions.map((promotion: MerchantPromotion) => {
          const store = getStoreDetails(promotion.storeId);
          if (!store) return null;
          const isSelected = selectedPromotionId === promotion.id;
          return (
            <li
              key={promotion.id}
              className="overflow-hidden rounded-2xl border border-pi-gold-400/60 bg-card shadow-sm"
            >
              <div className="flex items-start gap-3 p-4">
                <StoreIcon icon={store.icon} accent="pi" className="size-12 shrink-0" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs text-muted-foreground">{store.name}</p>
                  <h3 className="font-semibold">{t(promotion.title)}</h3>
                  <p className="mt-1 inline-flex items-center gap-1 rounded-full bg-pi-gold-100 px-2.5 py-1 text-xs font-bold text-pi-gold-700">
                    <TicketPercent className="size-3.5" aria-hidden="true" />
                    {promotion.kind === "discount"
                      ? t("common.percentOff").replace("{pct}", String(promotion.discountPercent))
                      : freeDeliveryLabel(store.id)}
                  </p>
                  <Button
                    type="button"
                    size="sm"
                    disabled={!isActorActive(store.id) || isStorePaused(store.id)}
                    aria-pressed={isSelected}
                    onClick={() => {
                      choosePromotion(promotion.id);
                      openStore(store);
                    }}
                    className="mt-3 w-full bg-pi-violet-700 text-white hover:bg-pi-violet-600"
                  >
                    {isSelected
                      ? t("customer.promotions.continueShopping")
                      : t("customer.promotions.useOffer")}
                  </Button>
                </div>
              </div>
            </li>
          );
        })}
      </ul>
    );
  }

  const supportResult = supportMessage && (
    <p role="status" className="rounded-xl bg-pi-violet-100 p-3 text-sm text-pi-violet-700">
      {supportMessage}
    </p>
  );

  function renderProfilePage(page: ProfilePage) {
    switch (page) {
      case "personal":
        return (
          <div className="rounded-2xl border border-border bg-card p-4">
            <p className="text-sm text-muted-foreground">{t("customer.profile.username")}</p>
            <p className="mt-1 text-lg font-bold"><bdi>@{username}</bdi></p>
            <p className="mt-4 text-sm text-muted-foreground">{t("customer.profile.accountType")}</p>
            <p className="font-semibold">{t("customer.profile.previewAccount")}</p>
          </div>
        );
      case "coupons":
        return (
          <>
            <p className="text-sm text-muted-foreground">{t("customer.profile.couponDescription")}</p>
            {renderPromotions()}
          </>
        );
      case "plus":
        return (
          <div className="rounded-2xl bg-pi-violet-700 p-5 text-white shadow-md">
            <Star className="mb-3 size-8 text-pi-gold-400" aria-hidden="true" />
            <h3 className="text-xl font-bold">OmniDrop Plus</h3>
            <p className="mt-2 text-sm text-white/85">{t("customer.profile.plusDescription")}</p>
            <p className="mt-4 rounded-xl bg-white/10 p-3 text-sm">{t("customer.profile.plusDemo")}</p>
          </div>
        );
      case "help":
        return (
          <div className="flex flex-col gap-3">
            <div className="rounded-2xl border border-border bg-card p-4">
              <h3 className="flex items-center gap-2 font-semibold">
                <Headphones className="size-5 text-pi-violet-700" aria-hidden="true" />
                {t("customer.profile.helpTitle")}
              </h3>
              <p className="mt-2 text-sm text-muted-foreground">
                {t("customer.help.description")}
              </p>
            </div>
            {CUSTOMER_HELP_ISSUES.map((issue) => (
              <button
                key={issue.id}
                type="button"
                onClick={() => {
                  setSupportIssue(issue.id);
                  setSupportMessage(null);
                  openProfilePage("help/issue");
                }}
                className="flex items-center justify-between gap-3 rounded-xl border border-border bg-card p-3 text-start text-sm font-semibold"
              >
                <span>
                  <span className="block text-[10px] font-medium uppercase text-muted-foreground">
                    {t(issue.categoryKey)}
                  </span>
                  {t(issue.labelKey)}
                </span>
                <ChevronRight className="size-4 shrink-0 rtl:-scale-x-100" aria-hidden="true" />
              </button>
            ))}
            {supportResult}
            <section aria-labelledby="customer-my-requests" className="mt-2 flex flex-col gap-2">
              <h3 id="customer-my-requests" className="font-semibold">
                {t("ui.customerView.myRequests")} ({customerTickets.length})
              </h3>
              <p className="text-xs text-muted-foreground">
                {t("ui.customerView.statusOfWhatYouSentAndAnswers")}
              </p>
              <SupportTicketList tickets={customerTickets} />
            </section>
            <button
              type="button"
              onClick={() => openProfilePage("notifications")}
              className="mt-2 inline-flex items-center gap-2 font-semibold text-pi-violet-700"
            >
              <Bell className="size-4" aria-hidden="true" />
              {t("customer.profile.viewNotifications")}
            </button>
          </div>
        );
      case "help/issue": {
        const issue = CUSTOMER_HELP_ISSUES.find((item) => item.id === supportIssue);
        if (!issue) return null;
        return (
          <>
            <div className="flex flex-col gap-3 rounded-xl border border-border bg-card p-4">
              <h3 className="font-semibold">{t(issue.labelKey)}</h3>
              <p className="text-sm text-muted-foreground">
                {t(issue.protocolKey)}
              </p>
              {myOrders.length > 0 && (
                <label className="text-sm font-medium">
                  {t("customer.help.associatedOrder")}
                  <select
                    value={supportOrderId}
                    onChange={(event) => setSupportOrderId(event.target.value)}
                    className="mt-1 w-full rounded-lg border border-border bg-background px-3 py-2"
                  >
                    <option value="">{t("customer.help.noOrder")}</option>
                    {myOrders.map((order) => (
                      <option key={order.id} value={order.id}>
                        {order.id} · {t(`status.${order.status}`)}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <Button
                type="button"
                onClick={submitCustomerHelp}
                className="bg-pi-violet-700 text-white hover:bg-pi-violet-600"
              >
                {t("customer.help.createTicket")}
              </Button>
            </div>
            {supportResult}
          </>
        );
      }
      case "addresses":
        return (
          <>
            <label className="block rounded-2xl border border-border bg-card p-4">
              <span className="text-sm font-semibold">{t("customer.profile.deliveryAddress")}</span>
              <input
                value={deliveryAddress}
                onChange={(event) => setDeliveryAddress(event.target.value)}
                placeholder={t("customer.profile.addressPlaceholder")}
                className="mt-2 w-full rounded-xl border border-border bg-background px-3 py-3 text-sm focus:outline-none focus:ring-2 focus:ring-pi-violet-700"
              />
              <span className="mt-2 block text-xs text-muted-foreground">{t("customer.profile.addressSaved")}</span>
            </label>
            {renderPointField("delivery")}
            {/* CAB: coverage and pilot status moved here from the Home summary. */}
            <div className="flex items-start gap-3 rounded-2xl bg-pi-violet-100 p-4 text-sm text-pi-violet-900">
              <MapPin className="mt-0.5 size-5 shrink-0 text-pi-violet-700" aria-hidden="true" />
              <p>
                <span className="block text-xs text-pi-violet-700">{t("signup.cityHint")}</span>
                <span className="block font-semibold">
                  {t("ui.customerView.value1UpToValue2KmFromThe", { value1: ACTIVE_CITY.name, value2: ACTIVE_CITY.maxRadiusKm })}
                </span>
                <span className="block text-xs">{t("market." + ACTIVE_CITY.regulatoryStatus)}</span>
              </p>
            </div>
          </>
        );
      case "favorites":
        return renderStoreList(
          activeStores.filter((store) => favorites.includes(store.id)),
        );
      case "wallet":
        // Mainnet: no simulated balance, points or coupons that look real.
        return mainnetExploring ? <MainnetNotice attempts={0} /> : (
          <div className="flex flex-col gap-3">
            <div className="rounded-2xl border border-border bg-card p-4">
              <div className="flex items-center gap-3">
                <div className="flex size-12 items-center justify-center rounded-full bg-pi-violet-100 text-pi-violet-700">
                  <Wallet className="size-6" aria-hidden="true" />
                </div>
                <div>
                  <p className="text-sm text-muted-foreground">{t("customer.profile.testBalance")}</p>
                  <Price amount={balance} className="text-lg text-pi-violet-700" />
                </div>
              </div>
              <p className="mt-3 text-xs text-muted-foreground">{t("customer.profile.walletDemoNote")}</p>
              {realPiPayments && (
                <p className="mt-2 text-xs font-semibold text-pi-violet-700">{t("customer.courier.pilotBalance")}</p>
              )}
              <Button
                type="button"
                onClick={topUp}
                className="mt-4 h-auto min-h-11 w-full whitespace-normal bg-pi-violet-700 text-white hover:bg-pi-violet-600"
              >
                {t("customer.profile.addTestPi")}
              </Button>
            </div>
            <section className="rounded-2xl border border-border bg-card p-4">
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    $OMNI
                  </p>
                  <p className="whitespace-nowrap text-xl font-bold tabular-nums text-pi-violet-700 sm:text-2xl">
                    {customerOmniBalance} $OMNI
                  </p>
                </div>
                <Sparkles className="size-8 text-pi-gold-400" strokeWidth={1.5} aria-hidden="true" />
              </div>
              <p className="mt-2 text-xs text-muted-foreground">{t("legal.privacy.text43")}</p>
              <p className="mt-2 text-sm text-muted-foreground">
                {t("customer.profile.freeDeliveryCoupons").replace(
                  "{count}",
                  String(freeDeliveryCoupons),
                )}
              </p>
              <Button
                type="button"
                disabled={customerOmniBalance < 15}
                onClick={redeemCustomerCoupon}
                className="mt-3 h-auto min-h-11 w-full whitespace-normal bg-pi-violet-700 text-white hover:bg-pi-violet-600"
              >
                {t("customer.profile.redeemFreeDelivery")}
              </Button>
              {omniMessage && (
                <p role="status" className="mt-2 text-sm text-pi-violet-700">
                  {omniMessage}
                </p>
              )}
            </section>
            <section className="rounded-2xl border border-border bg-card p-4">
              <h3 className="font-semibold">{t("customer.profile.referralTitle")}</h3>
              <p className="mt-1 break-all text-xs text-muted-foreground">
                {PINET_URL}
              </p>
              <Button
                type="button"
                variant="outline"
                onClick={copyReferralLink}
                className="mt-3 w-full"
              >
                <Copy className="size-4" aria-hidden="true" />
                {t("cart.splitCopyLink")}
              </Button>
              {referralMessage && (
                <p role="status" className="mt-2 text-sm text-pi-violet-700">
                  {referralMessage}
                </p>
              )}
            </section>
          </div>
        );
      case "notifications":
        return (
          <div className="flex flex-col gap-3">
            <label className="flex items-center justify-between gap-4 rounded-2xl border border-border bg-card p-4">
              <span>
                <span className="block font-semibold">{t("customer.profile.notifications")}</span>
                <span className="text-sm text-muted-foreground">{t("customer.profile.notificationsDescription")}</span>
              </span>
              <input
                type="checkbox"
                checked={notificationsEnabled}
                onChange={(event) => {
                  setNotificationsEnabled(event.target.checked);
                  if (event.target.checked) void askSystemNotices();
                }}
                className="size-5 accent-pi-violet-700"
              />
            </label>
            {realAccount && <AlertSetupNotice always />}
            {myOrders.length === 0 ? (
              <p className="rounded-xl bg-secondary/60 p-4 text-sm text-muted-foreground">
                {t("customer.profile.noNotifications")}
              </p>
            ) : (
              myOrders.slice(0, 5).map((order) => (
                <div key={order.id} className="flex items-center gap-3 rounded-xl border border-border bg-card p-3">
                  <Bell className="size-4 shrink-0 text-pi-violet-700" aria-hidden="true" />
                  <p className="text-sm">{orderUpdate(order)}</p>
                </div>
              ))
            )}
          </div>
        );
      case "legal":
        return (
          <div className="rounded-2xl border border-border bg-card p-4 text-sm">
            <h3 className="font-semibold">{t("customer.profile.legalTitle")}</h3>
            <p className="mt-2 text-muted-foreground">{t("customer.profile.legalDescription")}</p>
            <p className="mt-3 text-xs font-semibold text-pi-violet-700">{t("legal.privacy.text4")}</p>
          </div>
        );
    }
  }

  function renderOrders() {
    const filteredOrders = myOrders.filter((order) => {
      if (orderFilter === "active") {
        return order.status === "new" || order.status === "preparing" || order.status === "ready";
      }
      if (orderFilter === "delivered") return order.status === "delivered";
      return order.status === "cancelled";
    });
    const filterOptions: OrderFilter[] = ["active", "delivered", "cancelled"];

    return (
      <section aria-labelledby="customer-orders-title" className="flex flex-col gap-4">
        <div className="flex items-center gap-3">
          <OmniBackButton />
          <div className="min-w-0">
            <h2 id="customer-orders-title" className="text-2xl font-bold text-pi-violet-700">
              {t("customer.ordersTitle")}
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">{t("customer.orders.subtitle")}</p>
          </div>
        </div>
        <div className="grid grid-cols-3 gap-1 rounded-xl bg-pi-violet-100 p-1" role="group" aria-label={t("customer.orders.filtersLabel")}>
          {filterOptions.map((filter) => (
            <button
              key={filter}
              type="button"
              aria-pressed={orderFilter === filter}
              onClick={() => nav.switchTo(filter === "active" ? "orders" : `orders/${filter}`)}
              className={`rounded-lg px-2 py-2 text-xs font-semibold ${
                orderFilter === filter
                  ? "bg-pi-violet-700 text-white shadow-sm"
                  : "text-pi-violet-700"
              }`}
            >
              {t(`customer.orders.filters.${filter}`)}
            </button>
          ))}
        </div>
        {socialMessage && (
          <p role="status" className="rounded-xl bg-pi-violet-100 px-4 py-3 text-sm text-pi-violet-700">
            {socialMessage}
          </p>
        )}
        {filteredOrders.length === 0 ? (
          <Empty className="rounded-2xl border border-dashed border-border">
            <EmptyHeader>
              <EmptyTitle>
                {orderFilter === "cancelled"
                  ? t("customer.orders.noCancelled")
                  : t("customer.noOrders")}
              </EmptyTitle>
              <EmptyDescription>
                {orderFilter === "cancelled"
                  ? t("customer.orders.cancelledNote")
                  : t("customer.noOrdersDesc")}
              </EmptyDescription>
            </EmptyHeader>
            {orderFilter !== "cancelled" && (
              <Button
                onClick={() => chooseTab("home")}
                className="bg-pi-violet-700 text-white hover:bg-pi-violet-600"
              >
                {t("customer.startShopping")}
              </Button>
            )}
          </Empty>
        ) : orderFilter === "active" ? (
          filteredOrders.map((order) => (
            <article key={order.id} className="flex flex-col gap-3 overflow-hidden rounded-2xl border border-border bg-card p-4 shadow-sm">
              <OrderCover order={order} showStatus={false} />
              <OrderProgress order={order} />
              <Button
                type="button"
                onClick={() => openTracking(order)}
                className="h-auto min-h-11 w-full whitespace-normal bg-pi-violet-700 text-white hover:bg-pi-violet-600"
              >
                {t("ui.orderCard.orderTracking")}
                <ChevronRight className="size-4 rtl:-scale-x-100" aria-hidden="true" />
              </Button>
            </article>
          ))
        ) : (
          filteredOrders.map((order) => (
            <OrderCard
              key={order.id}
              order={order}
              showCustomer={false}
              accent="pi"
              customerReceipt
              footer={orderFooter(order)}
            />
          ))
        )}
      </section>
    );
  }

  /** What the customer can do with an order, under its details. */
  function orderFooter(order: Order) {
    return (
      <div className="flex flex-col gap-3">
        <OrderSettlement order={order} role="customer" />
        {order.status === "new" && (
          <Button
            type="button"
            variant="outline"
            onClick={() => cancelCustomerOrder(order)}
            className="w-full border-destructive text-destructive hover:bg-destructive/10"
          >
            {t("customer.orders.cancel")}
          </Button>
        )}
        {order.status !== "cancelled" && (
          <Button
            type="button"
            variant="outline"
            disabled={!isActorActive(order.storeId) || isStorePaused(order.storeId)}
            onClick={() => addOrderAgain(order)}
            className="w-full border-pi-violet-700 text-pi-violet-700 hover:bg-pi-violet-100"
          >
            <ShoppingBasket className="size-4" aria-hidden="true" />
            {t("customer.orders.repeat")}
          </Button>
        )}
        {order.status === "delivered" && (
          <Button
            type="button"
            variant="outline"
            onClick={() => shareReview(order)}
            className="w-full border-pi-violet-700 text-pi-violet-700 hover:bg-pi-violet-100"
          >
            <Star className="size-4" aria-hidden="true" />
            {t("customer.orders.shareReview")}
          </Button>
        )}
      </div>
    );
  }

  function renderProfile() {
    if (profilePage) {
      return (
        <section className="flex flex-col gap-4">
          <div className="flex items-center gap-3">
            <OmniBackButton />
            <h2 className="min-w-0 text-2xl font-bold text-pi-violet-700">
              {t(`customer.profile.pages.${profilePage.split("/")[0]}`)}
            </h2>
          </div>
          {storageError && (
            <p role="status" className="rounded-xl bg-pi-gold-100 p-3 text-sm text-pi-gold-700">
              {t("customer.profile.storageError")}
            </p>
          )}
          {renderProfilePage(profilePage)}
        </section>
      );
    }

    return (
      <section className="flex flex-col gap-5">
        <div className="flex items-center gap-3">
          <OmniBackButton />
          <div className="min-w-0">
            <h2 className="text-2xl font-bold text-pi-violet-700">
              {t("customer.profile.greeting").replace("{username}", username)}
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">{t("customer.profile.subtitle")}</p>
          </div>
        </div>
        {/* CAB-1: language and reference currency live here, not in the header. */}
        <CustomerPreferences />
        <button
          type="button"
          onClick={() => openProfilePage("plus")}
          className="rounded-2xl bg-pi-violet-700 p-5 text-left text-white shadow-md"
        >
          <span className="flex items-center justify-between">
            <span className="text-xl font-bold">OmniDrop Plus</span>
            <Star className="size-6 text-pi-gold-400" aria-hidden="true" />
          </span>
          <span className="mt-2 block text-sm text-white/85">{t("customer.profile.plusDescription")}</span>
        </button>
        <div className="grid grid-cols-2 gap-3">
          {PROFILE_QUICK_LINKS.map(({ page, labelKey, Icon }) => (
            <button
              key={page}
              type="button"
              onClick={() => openProfilePage(page)}
              className="flex min-h-24 flex-col items-start justify-between rounded-2xl border border-border bg-card p-4 text-left shadow-sm hover:border-pi-violet-700/40"
            >
              <Icon className="size-5 text-pi-violet-700" aria-hidden="true" />
              <span className="font-semibold">{t(labelKey)}</span>
            </button>
          ))}
        </div>
        <div className="overflow-hidden rounded-2xl border border-border bg-card">
          {PROFILE_LINKS.map(({ page, labelKey, Icon }) => (
            <button
              key={page}
              type="button"
              onClick={() => openProfilePage(page)}
              className="flex w-full items-center gap-3 border-b border-border p-4 text-left last:border-0 hover:bg-pi-violet-50"
            >
              <Icon className="size-5 text-pi-violet-700" aria-hidden="true" />
              <span className="flex-1 font-medium">{t(labelKey)}</span>
              {page === "notifications" && hasUpdates && (
                <span className="size-2 rounded-full bg-pi-gold-400" aria-hidden="true" />
              )}
              <ChevronRight className="size-4 text-muted-foreground" aria-hidden="true" />
            </button>
          ))}
          <button
            type="button"
            onClick={() => setRole("merchant")}
            className="flex w-full items-center gap-3 border-b border-border p-4 text-left hover:bg-pi-violet-50"
          >
            <StoreIconLucide className="size-5 text-pi-violet-700" aria-hidden="true" />
            <span className="flex-1 font-medium">{t("customer.profile.registerBusiness")}</span>
            <ChevronRight className="size-4 text-muted-foreground" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => setRole("rider")}
            className="flex w-full items-center gap-3 p-4 text-left hover:bg-pi-violet-50"
          >
            <ShoppingBasket className="size-5 text-pi-violet-700" aria-hidden="true" />
            <span className="flex-1 font-medium">{t("customer.profile.beRider")}</span>
            <ChevronRight className="size-4 text-muted-foreground" aria-hidden="true" />
          </button>
        </div>
        <AndroidAppCard />
        {storageError && (
          <p role="status" className="rounded-xl bg-pi-gold-100 p-3 text-sm text-pi-gold-700">
            {t("customer.profile.storageError")}
          </p>
        )}
        <AdminPanelLink />
      </section>
    );
  }

  const homeStores = activeStores.filter((store) =>
    homeQuery.trim()
      ? matchesSearch(store, homeQuery, products, getStoreCategoryLabels(store, t), storeTagline(store, t))
      : homeCategory
        ? storeInHomeCategory(store, homeCategory)
        : false,
  );
  const superStores = activeStores.filter(
    (store) =>
      matchesSuperCategory(store, superCategory) &&
      matchesSearch(store, superQuery, products, getStoreCategoryLabels(store, t), storeTagline(store, t)),
  );
  const selectedHomeCategory = homeCategory && isHomeCategory(homeCategory)
    ? t(`customer.categories.${homeCategory}`)
    : "";
  // Home summary: the saved address as typed, with the city once (added only
  // when the address does not name it); no address offers to choose one.
  const savedAddress = deliveryAddress.trim();
  const deliverySummary = !savedAddress
    ? `${t("customer.home.chooseAddress")} · ${ACTIVE_CITY.name}`
    : savedAddress.toLocaleLowerCase().includes(ACTIVE_CITY.name.toLocaleLowerCase())
      ? savedAddress
      : `${savedAddress} · ${ACTIVE_CITY.name}`;
  // Same rule as the old bell on Home, now shown on Profile and Notifications.
  const hasUpdates = notificationsEnabled && myOrders.length > 0;

  return (
    <div className="flex flex-1 flex-col gap-5">
      {/* The home header climbs over the usual gap. */}
      {handoffNotice(tab === "home" && !activeStore ? "mb-5" : undefined)}
      {tab === "home" && !activeStore && (
        <header className="-mx-4 -mt-5 rounded-b-[24px] border-b-2 border-pi-gold-400/50 bg-linear-to-b from-pi-violet-900 via-pi-violet-900 to-pi-violet-700 px-4 pb-3 pt-2 text-white shadow-lg">
          {/* CAB: one 44 px row, destination and cart. Help and notifications
              stay in My Profile (with the updates dot); coverage is in Addresses. */}
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => openProfilePage("addresses")}
              className="flex min-h-11 min-w-0 flex-1 items-center gap-2 text-start"
            >
              <MapPin className="size-5 shrink-0 text-pi-gold-400" aria-hidden="true" />
              <span className="line-clamp-2 min-w-0 flex-1 text-sm leading-tight">
                <span className="text-white/75">{t("customer.home.deliveryTo")} · </span>
                <span className="font-semibold">{deliverySummary}</span>
              </span>
              <ChevronRight className="size-4 shrink-0 rtl:-scale-x-100" aria-hidden="true" />
            </button>
            <LanguageSelector compact screen="language" />
            <button
              type="button"
              onClick={() => nav.open("cart")}
              aria-label={t("customer.home.openCart")}
              className="relative flex size-11 shrink-0 items-center justify-center rounded-full bg-white/10 hover:bg-white/20"
            >
              <ShoppingCart className="size-5" aria-hidden="true" />
              {cartCount > 0 && (
                <span className="absolute -right-0.5 -top-0.5 flex size-5 items-center justify-center rounded-full bg-pi-gold-400 text-[10px] font-bold text-pi-violet-900">
                  {cartCount}
                </span>
              )}
            </button>
          </div>
          <label className="mt-2 flex min-h-11 items-center gap-2 rounded-2xl bg-white px-3.5 text-pi-violet-700 shadow-sm">
            <Search className="size-5 shrink-0" aria-hidden="true" />
            <input
              value={homeQuery}
              onChange={(event) => {
                setHomeQuery(event.target.value);
                setHomeCategory(null);
                if (event.target.value.trim()) nav.open("browse");
                else nav.close("browse");
              }}
              placeholder={t("customer.home.searchPlaceholder")}
              aria-label={t("customer.home.searchPlaceholder")}
              className="w-full bg-transparent text-sm text-foreground outline-none placeholder:text-muted-foreground"
            />
          </label>

          {/* Mandados Express banner: a real button, so Tab, Enter and Space work. */}
          {/* Golden Ticket: engraved metallic bronze/champagne (3-tone gradient, inner highlight), diagonal sheen, perforated edge before the reward. */}
          <button
            type="button"
            aria-haspopup="dialog"
            className="relative mt-2.5 block w-full overflow-hidden rounded-xl border border-[#FCE6BC] bg-[linear-gradient(135deg,#F3D49B_0%,#D49642_48%,#B57324_100%)] px-3 py-2 text-left shadow-[inset_0_1px_0_rgba(255,255,255,0.5),inset_0_-1px_0_rgba(90,58,18,0.25),0_4px_12px_-3px_rgba(90,58,18,0.4)] transition-[filter] hover:brightness-105 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
            onClick={openErrands}
          >
            {/* Diagonal satin reflection (static, no animation). */}
            <span
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 bg-[linear-gradient(115deg,transparent_30%,rgba(255,255,255,0.32)_48%,transparent_65%)]"
            />
            <span className="relative flex items-center gap-2.5">
              <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-[#1C140A]/10 text-[#1C140A] ring-1 ring-[#1C140A]/20">
                <Truck className="size-4" aria-hidden="true" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-balance break-words text-sm font-bold leading-tight text-[#1C140A]">
                  {t("customer.courier.title")}
                </span>
                <span className="mt-0.5 block break-words text-xs font-medium leading-tight text-[#1C140A]">
                  {t("customer.courier.subtitle")}
                </span>
              </span>
              {/* Ticket stub: dashed perforation + the $OMNI the app credits on delivery. */}
              <span className="flex shrink-0 items-center gap-1.5 border-l border-dashed border-[#1C140A]/35 pl-2.5">
                <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-full bg-[#1C140A] px-2 py-0.5 text-[11px] font-bold text-[#FCE6BC] shadow-sm">
                  <Sparkles className="size-3" strokeWidth={1.5} aria-hidden="true" />
                  +{courierOmniReward} $OMNI
                </span>
                <ChevronRight className="size-4 text-[#1C140A]" aria-hidden="true" />
              </span>
            </span>
          </button>
          {/* Join OmniDrop, inside the brand header: same action as the Mi Perfil entries. */}
          <div className="mt-2 grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setRole("rider")}
                className="group flex min-w-0 items-center gap-1.5 rounded-xl border border-pi-gold-400/65 bg-[#154036]/90 px-2.5 py-2 text-xs font-semibold text-white shadow-sm shadow-black/20 transition-colors hover:border-pi-gold-400 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#FCE6BC]"
              >
                <Bike className="size-4 shrink-0 text-[#F3D49B]" aria-hidden="true" />
                <span className="min-w-0 flex-1 break-words text-start leading-tight">{t("customer.home.joinRider")}</span>
                <ChevronRight className="size-3.5 shrink-0 text-[#E3B774] transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => setRole("merchant")}
                className="group flex min-w-0 items-center gap-1.5 rounded-xl border border-pi-gold-400/65 bg-[#154036]/90 px-2.5 py-2 text-xs font-semibold text-white shadow-sm shadow-black/20 transition-colors hover:border-pi-gold-400 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#FCE6BC]"
              >
                <StoreIconLucide className="size-4 shrink-0 text-[#F3D49B]" aria-hidden="true" />
                <span className="min-w-0 flex-1 break-words text-start leading-tight">{t("customer.home.joinMerchant")}</span>
                <ChevronRight className="size-3.5 shrink-0 text-[#E3B774] transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
              </button>
          </div>
        </header>
      )}

      {/* A store opens over the page it came from, and Back returns there. */}
      {activeStore && <StoreMenu store={activeStore} deliveryPoint={deliveryPoint} />}

      {tab === "home" && !activeStore && (
        browsing ? (
          <section className="flex flex-col gap-3">
            <div className="flex items-center gap-3">
              <OmniBackButton />
              <h2 className="min-w-0 text-xl font-bold text-pi-violet-700">
                {homeQuery.trim()
                  ? t("customer.browse.searchResults")
                  : selectedHomeCategory}
              </h2>
            </div>
            {renderStoreList(homeStores)}
          </section>
        ) : (
          <>
            {/* Promos start right under the violet header (tight 8 px gap). */}
            <div className="-mt-3 flex flex-col gap-2">
            {/* Promos first, right under Mandados Express. A deep brand-violet plane
                comes from the right edge to ~96% of the width and wraps the
                whole carousel (12 px visible above, below and on the curved
                side). Only true offers: approved store promotions, a merienda
                suggestion (no price claim) and the real $OMNI rule. */}
            <AndroidAppBanner />
            {mainnetExploring && <EvaluatorInvite />}
            {!mainnetExploring && <section aria-labelledby="customer-cravings-title" className="-mx-4">
              <div className="ml-[4%] flex flex-col gap-2 rounded-l-[2rem] border-y border-l border-pi-gold-400/35 bg-pi-violet-900 py-3 pl-3 text-white shadow-md">
                <div className="flex items-center justify-between gap-3 pl-1 pr-4">
                  <h2 id="customer-cravings-title" className="text-lg font-extrabold text-white">
                    {t("ui.customerView.piDealsAndCravings")}
                  </h2>
                  <div className="flex shrink-0 gap-2">
                    {([-1, 1] as const).map((direction) => {
                      const ArrowIcon = direction === -1 ? ChevronLeft : ChevronRight;
                      return (
                        <button
                          key={direction}
                          type="button"
                          aria-controls="customer-promo-rail"
                          aria-label={
                            direction === -1
                              ? t("ui.customerView.previousPromotion")
                              : t("ui.customerView.nextPromotion")
                          }
                          onClick={() => scrollPromoRail(direction)}
                          className="flex size-8 items-center justify-center rounded-full border border-pi-gold-400 bg-white/10 text-pi-gold-400 shadow-sm transition-colors hover:bg-white/20 active:scale-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pi-gold-400"
                        >
                          <ArrowIcon className="size-4 rtl:-scale-x-100" aria-hidden="true" />
                        </button>
                      );
                    })}
                  </div>
                </div>
                <ul
                  id="customer-promo-rail"
                  ref={promoRailRef}
                  onPointerDown={handlePromoPointerDown}
                  onPointerMove={handlePromoPointerMove}
                  onPointerUp={handlePromoPointerEnd}
                  onPointerCancel={handlePromoPointerEnd}
                  onClickCapture={(event) => {
                    if (!promoSuppressClick.current) return;
                    promoSuppressClick.current = false;
                    event.preventDefault();
                    event.stopPropagation();
                  }}
                  onDragStart={(event) => event.preventDefault()}
                  className="flex cursor-grab snap-x snap-mandatory gap-3 overflow-x-auto scroll-smooth pb-1 pr-4 select-none [scrollbar-width:none]"
                >
                  {/* "Portada Principal (Hero)" placements live now: first cards of the carousel. */}
                  {getLivePlacements("hero").map((placement) => {
                    const heroStore = getStoreDetails(placement.storeId);
                    if (!heroStore || !isActorActive(heroStore.id)) return null;
                    const offerPromotionId = placement.offer?.promotionId;
                    return (
                      <li key={`hero-${placement.id}`} className="w-[82%] shrink-0 snap-start">
                        {renderPromoCard({
                          photo: placement.offer?.targetProductId
                            ? getProductPhoto(placement.offer.targetProductId, heroStore.id, heroStore.icon)
                            : getStoreCoverPhoto(heroStore.id, heroStore.icon),
                          // A product photo uploaded by the merchant wins over the generic one.
                          src: placement.offer?.targetProductId ? getProductImage(placement.offer.targetProductId) : undefined,
                          theme: getStoreTheme(heroStore.icon),
                          badge: placementOfferLabel(placement.offer, heroStore.id) ?? (t("ui.customerView.featured")),
                          // One product: its name, with the store below. Whole store: name + optional text.
                          title: placement.offer?.targetProductName
                            ? placement.offer.targetProductName
                            : placement.offer?.text
                              ? `${heroStore.name} · ${placement.offer.text}`
                              : heroStore.name,
                          subtitle: placement.offer?.targetProductName ? heroStore.name : storeTagline(heroStore, t),
                          disabled: isStorePaused(heroStore.id),
                          onClick: () => {
                            if (offerPromotionId && approvedPromotions.some((promotion) => promotion.id === offerPromotionId)) {
                              choosePromotion(offerPromotionId);
                            }
                            openStore(heroStore);
                          },
                        })}
                      </li>
                    );
                  })}
                  {(() => {
                    const bakery = getStoreDetails("risebake");
                    // An approved bakery promotion already covers the merienda.
                    if (!bakery || getLivePlacementStoreIds("hero").includes(bakery.id)) {
                      return null;
                    }
                    return (
                      <li className="w-[82%] shrink-0 snap-start">
                        {renderPromoCard({
                          photo: PROMO_PHOTOS.merienda,
                          theme: CATEGORY_THEMES.cafe,
                          badge: t("ui.customerView.afternoonSnack"),
                          title: t("ui.customerView.coffeeCroissant"),
                          subtitle: bakery.name,
                          disabled: !isActorActive(bakery.id) || isStorePaused(bakery.id),
                          onClick: () => openStore(bakery),
                        })}
                      </li>
                    );
                  })()}
                  <li className="w-[82%] shrink-0 snap-start">
                    {renderPromoCard({
                      photo: PROMO_PHOTOS.omniBonus,
                      theme: CATEGORY_THEMES.icecream,
                      badge: "+5 $OMNI",
                      title: t("ui.customerView.bonusPayingWithPi"),
                      subtitle:
                        t("ui.customerView.5PerDeliveredOrder10OnExpress"),
                      pulse: true,
                      onClick: () => chooseTab("promotions"),
                    })}
                  </li>
                  {[
                    { photo: PROMO_PHOTOS.iceCream, category: "iceCream" as const, theme: CATEGORY_THEMES.icecream },
                    { photo: PROMO_PHOTOS.burger, category: "bakery" as const, theme: CATEGORY_THEMES.bakery },
                  ]
                    .map((craving) => (
                    <li key={craving.photo} className="w-[82%] shrink-0 snap-start">
                      {renderPromoCard({
                        photo: craving.photo,
                        theme: craving.theme,
                        badge: "+5 $OMNI",
                        title: t(`customer.categories.${craving.category}`),
                        subtitle: t("ui.customerView.todaySCraving"),
                        onClick: () => openCategory(craving.category),
                      })}
                    </li>
                  ))}
                </ul>
              </div>
            </section>}
            </div>

            {renderNewStores()}

            {/* Food categories with an even height: all five tiles share the
                same row height (Helados is a thin panorama, not a giant
                block). Supermercados follows as a thin panoramic banner. */}
            <section aria-labelledby="customer-categories-title" className="flex flex-col gap-3">
              {/* One compact line: the subtitle was removed to show more categories. */}
              <h2 id="customer-categories-title" className="text-lg font-extrabold leading-tight text-pi-violet-900">
                {t("customer.home.categoriesTitle")}
              </h2>
              <div className="grid auto-rows-[8.5rem] grid-cols-2 gap-3">
                {HOME_CATEGORIES.filter((category) => category.featured && category.id !== "supermarket").map(
                  (category, index) => renderCategoryTile(category, index === 0 ? "col-span-2" : ""),
                )}
              </div>
            </section>

            {/* Supermercados: a light refined-gold plane from the left edge to ~96% of
                the width wraps the whole banner (12 px visible above, below
                and on the curved side). */}
            {HOME_CATEGORIES.filter((category) => category.id === "supermarket").map((category) => (
              <section key={category.id} aria-label={t(category.labelKey)} className="-mx-4">
                <div className="mr-[4%] rounded-r-[2rem] border-y border-r border-pi-gold-400/50 bg-pi-gold-100 py-3 pl-4 pr-3 shadow-sm">
                  {renderCategoryTile(category, "block h-28 w-full")}
                </div>
              </section>
            ))}

            {/* Secondary access: pharmacy and errands, away from food. Violet
                cards with a gold line mini-illustration (rings, spark, icon). */}
            <section aria-labelledby="customer-secondary-title" className="flex flex-col gap-2">
              <h2 id="customer-secondary-title" className="text-sm font-bold text-muted-foreground">
                {t("ui.customerView.needAPharmacyOrADelivery")}
              </h2>
              <div className="grid grid-cols-2 gap-3">
                {HOME_CATEGORIES.filter((category) => !category.featured).map(({ id, labelKey, theme }) => {
                  const Icon = CATEGORY_THEMES[theme].Icon;
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => openCategory(id)}
                      className="group relative flex min-h-28 flex-col justify-between overflow-hidden rounded-3xl border border-pi-gold-400/60 bg-linear-to-br from-pi-violet-900 via-pi-violet-900 to-pi-violet-700 p-3 text-left text-white shadow-md transition-transform active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pi-violet-700"
                    >
                      <span
                        aria-hidden="true"
                        className="pointer-events-none absolute -right-6 -top-6 size-24 rounded-full border border-pi-gold-400/25"
                      />
                      <span
                        aria-hidden="true"
                        className="pointer-events-none absolute -right-1 -top-1 size-14 rounded-full border border-pi-gold-400/45 transition-transform duration-500 group-hover:scale-110"
                      />
                      <span
                        aria-hidden="true"
                        className="pointer-events-none absolute right-16 top-4 size-1.5 rounded-full bg-pi-gold-400"
                      />
                      <span className="relative flex size-11 items-center justify-center rounded-2xl border border-pi-gold-400/70 bg-white/10 text-pi-gold-400">
                        <Icon className="size-6" aria-hidden="true" />
                      </span>
                      <span className="relative mt-3 block">
                        <span className="flex items-center justify-between gap-1 text-base font-extrabold leading-tight">
                          {t(labelKey)}
                          <ChevronRight className="size-4 shrink-0 text-pi-gold-400" aria-hidden="true" />
                        </span>
                        <span className="mt-0.5 block text-xs leading-snug text-pi-violet-100">
                          {t(id === "pharmacy" ? "customer.home.pharmacyHint" : "customer.home.errandsHint")}
                        </span>
                      </span>
                    </button>
                  );
                })}
              </div>
            </section>

            {/* "Promociones y Zona" placements also show on the home page. */}
            {renderFeaturedPromoStores()}
          </>
        )
      )}

      {tab === "super" && !activeStore && (
          <section className="flex flex-col gap-4">
            <div className="flex items-center gap-3">
              <OmniBackButton />
              <div className="min-w-0">
                <h2 className="text-2xl font-bold text-pi-violet-700">{t("customer.super.title")}</h2>
                <p className="mt-1 text-sm text-muted-foreground">{t("customer.super.subtitle")}</p>
              </div>
            </div>
            <label className="flex items-center gap-2 rounded-2xl border border-border bg-card px-4 py-3 text-pi-violet-700">
              <Search className="size-5 shrink-0" aria-hidden="true" />
              <input
                value={superQuery}
                onChange={(event) => setSuperQuery(event.target.value)}
                placeholder={t("customer.super.searchPlaceholder")}
                aria-label={t("customer.super.searchPlaceholder")}
                className="w-full bg-transparent text-sm text-foreground outline-none placeholder:text-muted-foreground"
              />
            </label>
            <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1" role="group" aria-label={t("customer.super.categoriesLabel")}>
              {SUPER_CATEGORIES.map(({ id, labelKey }) => (
                <button
                  key={id}
                  type="button"
                  aria-pressed={superCategory === id}
                  onClick={() => setSuperCategory(id)}
                  className={`whitespace-nowrap rounded-full px-4 py-2 text-sm font-semibold ${
                    superCategory === id
                      ? "bg-pi-violet-700 text-white"
                      : "bg-pi-violet-100 text-pi-violet-700"
                  }`}
                >
                  {t(labelKey)}
                </button>
              ))}
            </div>
            {renderStoreList(superStores, true)}
          </section>
      )}

      {tab === "promotions" && !activeStore && (
        <section className="flex flex-col gap-4">
          <div className="flex items-start gap-3">
            <OmniBackButton />
            <div className="min-w-0 flex-1 rounded-2xl bg-pi-violet-700 p-5 text-white">
              <p className="text-sm text-white/75">{t("customer.promotions.eyebrow")}</p>
              <h2 className="mt-1 text-2xl font-bold">{t("customer.promotions.title")}</h2>
              <p className="mt-2 text-sm text-white/85">{t("customer.promotions.subtitle")}</p>
            </div>
          </div>
          {renderFeaturedPromoStores()}
          {renderPromotions()}
        </section>
      )}

      {refusedErrandId && (
        <div role="alert" className="-order-1 flex items-start gap-3 rounded-xl bg-warning px-4 py-3 text-sm text-warning-foreground">
          <p className="min-w-0 flex-1">
            <strong className="block"><bdi>{refusedErrandId}</bdi></strong>
            {t("customer.courier.refused")}
          </p>
          <button
            type="button"
            onClick={dismissRefusedErrand}
            aria-label={t("picker.close")}
            className="-m-2 flex size-11 shrink-0 items-center justify-center rounded-full"
          >
            <X className="size-5" aria-hidden="true" />
          </button>
        </div>
      )}

      {tab === "orders" && !activeStore && (
        <>
          {orderActionMessage && (
            <p role="status" className="rounded-xl bg-pi-violet-100 px-4 py-3 text-sm text-pi-violet-700">
              {orderActionMessage}
            </p>
          )}
          {justPlaced && !refusedErrandId && (!tracked || getTrackingStage(tracked) === 0) && (
            <p role="status" className="rounded-xl bg-pi-violet-100 px-4 py-3 text-sm text-pi-violet-700">
              <Check className="mr-2 inline size-4" aria-hidden="true" />
              {/* Changing to Merchant is a step of the demo only. */}
              {t(justPlaced === "store" && !realPiPayments ? "customer.orderPlaced" : "customer.orderPlacedLive")}
            </p>
          )}
          {realAccount && activeOrders.length > 0 && <AlertSetupNotice />}
          {tracked ? <OrderTracking order={tracked} footer={orderFooter(tracked)} /> : renderOrders()}
        </>
      )}

      {tab === "profile" && !activeStore && renderProfile()}

      {/* Not over the tracking: it would cover the rider and the delivery code. */}
      {cartCount > 0 && !tracked && (
        <div className="fixed inset-x-0 bottom-[var(--omni-nav-offset)] z-30 px-4">
          <Button
            type="button"
            onClick={() => nav.open("cart")}
            className="mx-auto flex h-14 w-full max-w-md items-center justify-between rounded-2xl bg-pi-violet-700 px-5 text-white shadow-lg hover:bg-pi-violet-600"
          >
            <span className="flex items-center gap-2">
              <ShoppingCart className="size-5" aria-hidden="true" />
              {t("customer.cartButton")} ({cartCount})
            </span>
            <Price stacked amount={cartSubtotal} className="text-end leading-tight text-white [&_.text-muted-foreground]:text-white/85" />
          </Button>
        </div>
      )}

      <CartSheet
        open={nav.top === "cart" && !crossing}
        onOpenChange={(open) => !open && nav.close("cart")}
        deliveryAddress={deliveryAddress}
        onDeliveryAddressChange={setDeliveryAddress}
        deliveryPoint={deliveryPoint}
        pointField={renderPointField("delivery")}
        customerPhone={customerPhone}
        phoneField={phoneField}
        handoff={handoff.native && (handoff.canSend || !handoff.checked)
          ? { send: handoff.send, notice: handoffNotice("mb-2"), ready: handoff.checked }
          : undefined}
        selectedPromotion={selectedPromotion}
        availablePromotions={cartPromotions}
        onSelectPromotion={choosePromotion}
        onRemovePromotion={() => {
          // Manual "Remove": no auto-apply again while the cart keeps these stores.
          setSelectedPromotionId(null);
          setPromotionSource("manual");
          setPromotionDismissedFor(cartStoreKey);
        }}
        onPlaced={() => {
          showPlaced("store", cartStoreSubtotals.size);
          setSelectedPromotionId(null);
          setPromotionSource("manual");
          setPromotionDismissedFor(null);
        }}
      />
      {reviewing && (
        <CartSheet
          key={reviewing.id}
          open
          onOpenChange={() => undefined}
          deliveryAddress={reviewing.selection.address}
          onDeliveryAddressChange={() => undefined}
          deliveryPoint={reviewing.selection.deliveryCoordinates}
          customerPhone={reviewing.selection.customerPhone ?? ""}
          purchase={reviewing}
          onPurchaseChanged={() => void handoff.refresh()}
          onPurchaseEnded={endHandoff}
          selectedPromotion={approvedPromotions.find(({ id }) => id === reviewing.selection.promotionId) ?? null}
          onRemovePromotion={() => undefined}
          onPlaced={() => endHandoff(t("handoff.paid"))}
        />
      )}
      {crossing && (
        <BrandCover status={t(landing ? "handoff.paid" : handoff.crossing === "leaving" ? "handoff.opening" : handoff.offline ? "ui.appHeader.noConnectionToOmniDrop" : "handoff.checking")}>
          {handoff.crossing === "returning" && (
            <>
              <button type="button" className={COVER_BUTTON} onClick={handoff.stay}>{t("picker.close")}</button>
              <button type="button" className={COVER_BUTTON} onClick={() => { handoff.stay(); nav.reset("orders"); }}>{t("customer.tabs.orders")}</button>
            </>
          )}
        </BrandCover>
      )}
      {(handoffEnd || lookingForPurchase) && (
        <CheckoutEnd message={handoffEnd?.message ?? null} canReturn={handoffEnd?.canReturn ?? false} onLeft={() => setHandoffEnd(null)} />
      )}

      <Sheet
        open={nav.top === "errands"}
        onOpenChange={(open) => !open && nav.close("errands")}
      >
        <SheetContent
          side="bottom"
          closeLabel={t("picker.close")}
          className="mx-auto max-h-[88dvh] max-w-md overflow-y-auto rounded-t-3xl p-4 pb-[calc(1rem+var(--omni-bottom-safe))]"
        >
          <SheetHeader className="flex-row items-center gap-3 p-0 pr-8 text-left">
            <OmniBackButton />
            <div className="min-w-0">
              <SheetTitle className="flex items-center gap-2 text-pi-violet-700">
                <Package className="size-5" aria-hidden="true" />
                {t("customer.courier.title")}
              </SheetTitle>
              <SheetDescription>{t("customer.courier.description")}</SheetDescription>
            </div>
          </SheetHeader>
          <div className="mt-4 flex flex-col gap-3">
            {mainnetExploring && <MainnetNotice attempts={mainnetAttempts} />}
            {realPiPayments && (
              <p className="rounded-xl border border-pi-gold-400 bg-pi-gold-100 px-3 py-2 text-xs text-pi-violet-900">
                {t("customer.courier.pilotBalance")}
              </p>
            )}
            <label className="text-sm font-medium">
              {t("customer.courier.pickup")}
              <input
                value={courierPickupAddress}
                onChange={(event) => setCourierPickupAddress(event.target.value)}
                maxLength={160}
                placeholder={t("customer.courier.pickupPlaceholder")}
                className="mt-1 w-full rounded-xl border border-border bg-background px-3 py-3"
              />
            </label>
            {renderPointField("pickup")}
            <label className="text-sm font-medium">
              {t("customer.courier.dropoff")}
              <input
                value={courierDropoffAddress}
                onChange={(event) => setCourierDropoffAddress(event.target.value)}
                maxLength={160}
                placeholder={t("customer.courier.dropoffPlaceholder")}
                className="mt-1 w-full rounded-xl border border-border bg-background px-3 py-3"
              />
            </label>
            {renderPointField("dropoff")}
            <label className="text-sm font-medium">
              {t("customer.courier.descriptionField")}
              <input
                value={courierDescription}
                onChange={(event) => setCourierDescription(event.target.value)}
                maxLength={120}
                placeholder={t("customer.courier.descriptionPlaceholder")}
                className="mt-1 w-full rounded-xl border border-border bg-background px-3 py-3"
              />
            </label>
            {phoneField}
            <div className="rounded-xl bg-pi-violet-100 p-3">
              <div className="mb-2 flex items-center justify-between gap-3 text-sm">
                <span className="font-semibold">{t("customer.courier.distance")}</span>
                <span className="shrink-0 font-bold text-pi-violet-700">{courierDistanceKm ?? "—"}</span>
              </div>
              <p className="mb-2 text-xs text-muted-foreground">{t("customer.courier.distanceNote")}</p>
              <div className="flex items-center justify-between text-sm">
                <span className="font-semibold">{t("customer.courier.estimatedFee")}</span>
                {courierCouponUsed ? (
                  <span className="font-bold text-pi-violet-700">
                    {t("customer.courier.freeCoupon")}
                  </span>
                ) : (
                  <Price amount={courierFee} className="font-bold text-pi-violet-700" />
                )}
              </div>
              {realPiPayments && freeDeliveryCoupons > 0 && (
                <p className="mt-1 text-xs font-semibold text-stone-700">
                  {t("ui.customerView.omniCouponsAreNotUsedWithReal")}
                </p>
              )}
              <p className="mt-1 text-xs text-muted-foreground">
                {/* Distance tiers of the rider fee (Bloque 3B). */}
                {t("customer.courier.feeRule")
                  .replace("{t1}", formatPi(config.riderBaseFeePi))
                  .replace("{t2}", formatPi(config.riderTier2FeePi))
                  .replace("{t3}", formatPi(config.riderTier3FeePi))
                  .replace("{km}", formatPi(config.riderExtraPerKmPi))}
              </p>
              {/* Same reward as the card, recalculated with the distance between both points. */}
              <p className="mt-2 flex items-center gap-1.5 rounded-lg bg-[#0D2B24] px-2.5 py-1.5 text-xs font-semibold text-[#E3B774]">
                <Sparkles className="size-3.5 shrink-0" strokeWidth={1.5} aria-hidden="true" />
                {t("customer.courier.omniReward").replace("{omni}", String(courierOmniReward))}
              </p>
            </div>
            {courierError && (
              <p role="alert" className="rounded-lg bg-warning px-3 py-2 text-sm text-warning-foreground">
                {courierError}
              </p>
            )}
            <Button
              type="button"
              disabled={!mainnetExploring && (!configReady || courierFee <= 0 || courierQuoting)}
              aria-busy={courierQuoting}
              onClick={() => void submitCourierOrder()}
              className="bg-pi-violet-700 text-white hover:bg-pi-violet-600"
            >
              {t("customer.courier.request")}
            </Button>
          </div>
        </SheetContent>
      </Sheet>

      <Sheet open={nav.top === "map"} onOpenChange={(open) => !open && nav.close("map")}>
        <SheetContent
          side="bottom"
          closeLabel={t("picker.close")}
          className="mx-auto h-[92dvh] max-w-md gap-3 rounded-t-3xl p-4 pb-[calc(1rem+var(--omni-bottom-safe))]"
        >
          <SheetHeader className="flex-row items-center gap-3 p-0 pr-8 text-left">
            <OmniBackButton />
            <SheetTitle className="min-w-0 text-pi-violet-700">{t("customer.point.mark")}</SheetTitle>
          </SheetHeader>
          <LocationPicker
            address={addresses[mapTarget].trim()}
            initial={confirmedPoint(mapTarget)}
            onConfirm={(point) => {
              setPlaces((current) => ({ ...current, [mapTarget]: { address: addresses[mapTarget].trim(), point } }));
              setCourierError(null);
              nav.close("map");
            }}
          />
        </SheetContent>
      </Sheet>

      <NavigationPrompts exitText={t("nav.exitOrder")} />

      <nav
        aria-label={t("customer.navLabel")}
        className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-card pb-[var(--omni-bottom-safe)]"
      >
        <ul className="mx-auto grid max-w-md grid-cols-5 gap-1 px-2 py-1.5 max-[359px]:gap-0 max-[359px]:px-0.5">
          {CUSTOMER_TABS.map(({ id, labelKey, Icon }) => (
            <li key={id}>
              <button
                type="button"
                onClick={() => chooseTab(id)}
                aria-current={tab === id ? "page" : undefined}
                className={`relative flex min-h-14 w-full flex-col items-center justify-center gap-1 rounded-xl text-[10px] font-semibold ${
                  tab === id
                    ? "bg-pi-violet-700 text-white"
                    : "text-muted-foreground hover:bg-pi-violet-100"
                }`}
              >
                <Icon className="size-5" aria-hidden="true" />
                <span className="max-w-full text-center leading-none hyphens-auto [hyphenate-limit-chars:11] [overflow-wrap:anywhere]">{t(labelKey)}</span>
                {id === "profile" && hasUpdates && (
                  <span className="absolute end-[calc(50%-14px)] top-2 size-2 rounded-full bg-pi-gold-400" aria-hidden="true" />
                )}
              </button>
            </li>
          ))}
        </ul>
      </nav>
    </div>
  );
}
