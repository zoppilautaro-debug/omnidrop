"use client";

import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import {
  BadgeCheck,
  ArrowLeft,
  Bell,
  Bike,
  Check,
  ChevronLeft,
  ChevronRight,
  CircleDollarSign,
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
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { CartSheet } from "@/components/omnidrop/cart-sheet";
import { OrderCard } from "@/components/omnidrop/order-card";
import { OrderSettlement } from "@/components/omnidrop/order-settlement";
import { Price } from "@/components/omnidrop/price";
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
import { armAlertSoundUnlock, playDoorbellAlert, useNewItemAlert } from "@/lib/omnidrop/sound";
import { SupportTicketList } from "@/components/omnidrop/support-ticket-list";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { usePiAuth } from "@/contexts/pi-auth-context";
import { usePlatformConfig } from "@/contexts/platform-config-context";
import {
  PLACEMENT_OFFER_PROMOTION_PREFIX,
  useMerchantOperations,
  type MerchantPromotion,
  type PlacementOffer,
} from "@/contexts/merchant-operations-context";
import { useTranslation } from "@/lib/i18n";
import {
  getDeliveryEstimate,
  STORES,
  decodeItems,
  formatPi,
  getProduct,
  storeHasCategory,
  type Order,
  type Store,
} from "@/lib/omnidrop/data";
import { calculateOmniTokenRewards, calculateRiderFee } from "@/lib/omnidrop/financials";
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

const ADDRESS_KEY = "omnidrop_delivery_address";
const FAVORITES_KEY = "omnidrop_customer_favorites";
const NOTIFICATIONS_KEY = "omnidrop_customer_notifications";
// F6.3: last phone typed for the rider, saved as "+54 2235551234" on this phone only.
const PHONE_KEY = "omnidrop_customer_phone";
// Demo address of the active city (lib/omnidrop/cities.ts).
const DEFAULT_ADDRESS = ACTIVE_CITY.demoAddresses[0];
const DEFAULT_COURIER_DISTANCE_KM = 3;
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

/** i18n title of each preloaded demo promotion (DEMO_PROMOTIONS in data.ts). */
const DEMO_PROMOTION_TITLE_KEYS: Record<string, string> = {
  "demo-promo-merienda": "customer.promotions.demoPromotions.merienda",
  "demo-promo-gelato": "customer.promotions.demoPromotions.gelato",
};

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

/** Translated names of the rubros a store sells in, for multi-rubro search. */
function getStoreCategoryLabels(store: Store, t: (key: string) => string): string[] {
  return store.categories.filter(isHomeCategory).map((category) => t(`customer.categories.${category}`));
}

function matchesSearch(
  store: Store,
  query: string,
  products: readonly { storeId: string; name: string }[],
  categoryLabels: readonly string[] = [],
): boolean {
  const search = query.trim().toLocaleLowerCase();
  if (!search) return true;
  return (
    [store.name, store.category, store.tagline, ...categoryLabels].some((value) =>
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
  return store.id === "cornerrx" || store.id === "sparkgear";
}

const GUIDE_DISMISSED = "omnidrop:pilot-guide:dismissed";

function PilotGuide() {
  const { language } = useTranslation();
  const es = language === "es";
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    try {
      setVisible(sessionStorage.getItem(GUIDE_DISMISSED) !== "1");
    } catch {
      setVisible(true);
    }
  }, []);

  if (!visible) return null;
  const steps = es
    ? ["Cliente pide", "Comercio prepara", "Rider retira con PIN", "Entrega y auditoría"]
    : ["Customer orders", "Store prepares", "Rider picks up with PIN", "Delivery and audit"];

  return (
    <section aria-labelledby="pilot-guide-title" className="relative rounded-2xl border border-pi-gold-400/60 bg-card p-3 text-card-foreground">
      <h2 id="pilot-guide-title" className="pr-10 text-sm font-bold">
        {es ? "Pedí, pagá con Pi y seguí tu entrega" : "Order, pay with Pi and track your delivery"}
        <span className="block text-xs font-medium text-muted-foreground">
          {es ? "— Piloto Mar del Plata" : "— Mar del Plata pilot"}
        </span>
      </h2>
      <button
        type="button"
        aria-label={es ? "Cerrar guía rápida" : "Dismiss quick guide"}
        className="absolute right-1 top-1 size-[44px] rounded-full text-2xl hover:bg-secondary focus-visible:outline-2"
        onClick={() => {
          setVisible(false);
          try {
            sessionStorage.setItem(GUIDE_DISMISSED, "1");
          } catch {
            // Dismissal still works when storage is unavailable.
          }
        }}
      >
        ×
      </button>
      <ol className="mt-3 grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
        {steps.map((step, index) => (
          <li key={step} className="flex items-center gap-1.5">
            <span aria-hidden="true" className="grid size-5 shrink-0 place-items-center rounded-full bg-pi-violet-900 font-bold text-white">
              {index + 1}
            </span>
            {step}
          </li>
        ))}
      </ol>
    </section>
  );
}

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
    requestCourierQuote,
    createSupportTicket,
    supportTickets,
    redeemOmniTokens,
    realPiPayments,
  } = useOmnidrop();
  // Demo: one customer per browser, so every customer ticket here is theirs.
  const customerTickets = supportTickets.filter((ticket) => ticket.source === "customer");
  const { user } = usePiAuth();
  const { language, t } = useTranslation();
  const { config, ready: configReady, isActorActive } = usePlatformConfig();
  const {
    products,
    promotions,
    getStoreDetails,
    getApprovedPromotions,
    isStorePaused,
    isStoreClosed,
    getLivePlacementStoreIds,
    getLivePlacements,
    getProductImage,
  } = useMerchantOperations();
  const [tab, setTab] = useState<CustomerTab>("home");
  const [activeStore, setActiveStore] = useState<Store | null>(null);
  const [cartOpen, setCartOpen] = useState(false);
  const [courierOpen, setCourierOpen] = useState(false);
  const [justPlaced, setJustPlaced] = useState(false);
  const [homeQuery, setHomeQuery] = useState("");
  const [superQuery, setSuperQuery] = useState("");
  const [superCategory, setSuperCategory] = useState<SuperCategory>("all");
  const [homeCategory, setHomeCategory] = useState<HomeCategory | null>(null);
  const [orderFilter, setOrderFilter] = useState<OrderFilter>("active");
  const [profilePage, setProfilePage] = useState<ProfilePage | null>(null);
  const [deliveryAddress, setDeliveryAddress] = useState(DEFAULT_ADDRESS);
  const [selectedPromotionId, setSelectedPromotionId] = useState<string | null>(null);
  // "auto": applied by the cart itself; "manual": chosen by the customer (carousel, list or cart).
  const [promotionSource, setPromotionSource] = useState<"auto" | "manual">("manual");
  // Stores in the cart when the customer tapped "Remove": no auto-apply for that same cart.
  const [promotionDismissedFor, setPromotionDismissedFor] = useState<string | null>(null);
  const [courierPickupAddress, setCourierPickupAddress] = useState("");
  const [courierDropoffAddress, setCourierDropoffAddress] = useState("");
  const [courierDescription, setCourierDescription] = useState("");
  const [courierDistance, setCourierDistance] = useState(
    String(DEFAULT_COURIER_DISTANCE_KM),
  );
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
  /** F6.3: "" no phone, null typed but invalid (the order is not sent). */
  const customerPhone = !phoneNumber.trim()
    ? ""
    : isValidPhone(phoneNumber)
      ? formatPhone(phoneDialCode, phoneNumber)
      : null;
  // F6.3: the first touch unlocks the sound; a new rider message (including
  // "Estoy en la puerta" and the WhatsApp notice) rings the doorbell.
  useEffect(() => armAlertSoundUnlock(), []);
  useNewItemAlert(
    myOrders.flatMap((order) =>
      (order.chatMessages ?? []).filter((message) => message.sender === "rider").map((message) => message.id),
    ),
    notificationsEnabled,
    1,
    playDoorbellAlert,
  );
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
  /** Real offer badge of a paid placement ("20% OFF" or "Envío gratis"). */
  function placementOfferLabel(offer: PlacementOffer | undefined): string | null {
    if (!offer) return null;
    return offer.kind === "discount"
      ? t("common.percentOff").replace("{pct}", String(offer.discountPercent))
      : t("customer.promotions.freeDelivery");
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
        : t("customer.promotions.freeDelivery");
    return best.targetProductName ? `${label} · ${best.targetProductName}` : label;
  }
  const selectedPromotion = approvedPromotions.find(
    (promotion) => promotion.id === selectedPromotionId,
  ) ?? null;
  /** Preloaded demo promotions are shown in the active language. */
  function getPromotionTitle(promotion: MerchantPromotion): string {
    const key = DEMO_PROMOTION_TITLE_KEYS[promotion.id];
    return key ? t(key) : promotion.title;
  }
  const activeStores = STORES.flatMap((baseStore) => {
    const store = getStoreDetails(baseStore.id);
    return store && isActorActive(store.id) ? [store] : [];
  });
  const cartSubtotal = Object.entries(cart).reduce(
    (sum, [id, qty]) => sum + (getProduct(id, products)?.price ?? 0) * qty,
    0,
  );
  // Per store: fee and total delivery estimate to the saved address (demo coordinates).
  const getStoreDelivery = (store: Store) => {
    const estimate = getDeliveryEstimate(store, "bike", deliveryAddress);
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
    const store = getStoreDetails(promotion.storeId);
    return store ? getStoreDelivery(store).fee : 0;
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
  const parsedCourierDistance = Number(courierDistance);
  const courierFee =
    Number.isFinite(parsedCourierDistance) && parsedCourierDistance > 0
      ? calculateRiderFee(parsedCourierDistance, config)
      : 0;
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
        setDeliveryAddress(normalizedAddress);
      }

      const savedFavorites = window.localStorage.getItem(FAVORITES_KEY);
      if (savedFavorites) {
        const parsed: unknown = JSON.parse(savedFavorites);
        if (!Array.isArray(parsed)) {
          throw new Error("Saved customer favorites are not a list.");
        }
        setFavorites(
          parsed.filter(
            (id): id is string =>
              typeof id === "string" && STORES.some((store) => store.id === id),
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
      window.localStorage.setItem(FAVORITES_KEY, JSON.stringify(favorites));
      window.localStorage.setItem(NOTIFICATIONS_KEY, String(notificationsEnabled));
      // F6.3: an invalid phone being typed is not saved.
      if (customerPhone !== null) window.localStorage.setItem(PHONE_KEY, customerPhone);
      setStorageError(false);
    } catch (error) {
      console.error("Could not save customer preferences:", error);
      setStorageError(true);
    }
  }, [customerPhone, deliveryAddress, favorites, notificationsEnabled, preferencesReady]);

  /** F6.3: optional phone for the rider, shared by the cart and Mandados. */
  const phoneField = (
    <div className="flex flex-col gap-1">
      <PhoneField
        label={language === "es" ? "Teléfono / WhatsApp para el rider (opcional)" : "Phone / WhatsApp for the rider (optional)"}
        dialLabel={language === "es" ? "Prefijo del país" : "Country prefix"}
        dialCode={phoneDialCode}
        onDialCodeChange={setPhoneDialCode}
        value={phoneNumber}
        onChange={setPhoneNumber}
        required={false}
        placeholder={language === "es" ? "223 555 1234 (sin 0 ni 15)" : "223 555 1234"}
      />
      <span className={`text-xs ${customerPhone === null ? "font-semibold text-destructive" : "text-muted-foreground"}`}>
        {customerPhone === null
          ? language === "es"
            ? "Solo el número (6 a 12 dígitos), sin el prefijo del país. O dejalo vacío."
            : "Only the number (6 to 12 digits), without the country prefix. Or leave it empty."
          : language === "es"
            ? "Solo lo ve el rider que lleva tu pedido, después de retirarlo."
            : "Only the rider carrying your order sees it, after pickup."}
      </span>
    </div>
  );

  function chooseTab(nextTab: CustomerTab) {
    setTab(nextTab);
    setActiveStore(null);
    setProfilePage(null);
    setHomeCategory(null);
    if (nextTab === "orders") setJustPlaced(false);
  }

  function openProfilePage(page: ProfilePage) {
    setTab("profile");
    setActiveStore(null);
    setProfilePage(page);
  }

  function toggleFavorite(storeId: string) {
    setFavorites((current) =>
      current.includes(storeId)
        ? current.filter((id) => id !== storeId)
        : [...current, storeId],
    );
  }

  function addOrderAgain(order: Order) {
    for (const line of decodeItems(order.items, products)) {
      setQty(line.productId, (cart[line.productId] ?? 0) + line.qty);
    }
  }

  function cancelCustomerOrder(order: Order) {
    const result = cancelOrder(
      order.id,
      language === "es" ? "Cancelado por el cliente" : "Cancelled by customer",
      `@${username}`,
      true,
    );
    setOrderActionMessage(
      result.ok
        ? language === "es"
          ? `${order.id} cancelado. El saldo Test-Pi se reembolsó.`
          : `${order.id} cancelled. Test-Pi was refunded.`
        : language === "es"
          ? t("customer.orders.cancelFailed")
          : result.message ?? t("customer.orders.cancelFailed"),
    );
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
      details: t(selectedIssue.protocol),
      ...(supportOrderId ? { orderId: supportOrderId } : {}),
    });
    setSupportMessage(
      result.ok
        ? t("customer.help.ticketCreated").replace(
            "{id}",
            result.ticketId ?? "",
          )
        : language === "es"
          ? t("customer.help.ticketFailed")
          : result.message ?? t("customer.help.ticketFailed"),
    );
    if (result.ok) setSupportIssue(null);
  }

  async function submitCourierOrder() {
    if (courierQuoting) return;
    if (!configReady) {
      setCourierError(t("customer.courier.configLoading"));
      return;
    }
    if (
      !courierPickupAddress.trim() ||
      !courierDropoffAddress.trim() ||
      !courierDescription.trim() ||
      !Number.isFinite(parsedCourierDistance) ||
      parsedCourierDistance <= 0 ||
      parsedCourierDistance > 100 ||
      courierFee <= 0
    ) {
      setCourierError(t("customer.courier.invalid"));
      return;
    }
    if (customerPhone === null) {
      setCourierError(
        language === "es"
          ? "Revisá el teléfono: solo el número (6 a 12 dígitos), sin el prefijo del país. O dejalo vacío."
          : "Check the phone: only the number (6 to 12 digits), without the country prefix. Or leave it empty.",
      );
      return;
    }
    // Bloque 5: with cloud sync the server prices the mandado (distance-tier
    // fee, 15-minute Rate Lock); without it, or if it cannot, the local fee stays.
    setCourierQuoting(true);
    let quote: Awaited<ReturnType<typeof requestCourierQuote>>;
    try {
      quote = await requestCourierQuote(parsedCourierDistance);
    } finally {
      setCourierQuoting(false);
    }
    if (quote.status === "rejected") {
      setCourierError(t("customer.courier.invalid"));
      return;
    }
    const result = createCourierOrder({
      pickupAddress: courierPickupAddress.trim(),
      dropoffAddress: courierDropoffAddress.trim(),
      description: courierDescription.trim(),
      distanceKm: parsedCourierDistance,
      feePi: quote.status === "ok" ? quote.totalPi : courierFee,
      ...(quote.status === "ok" ? { quoteId: quote.quoteId } : {}),
      ...(customerPhone ? { customerPhone } : {}),
    });
    if (!result.ok) {
      setCourierError(
        language === "es"
          ? t("customer.courier.failed")
          : result.message ?? t("customer.courier.failed"),
      );
      return;
    }
    setCourierError(null);
    setCourierOpen(false);
    setJustPlaced(true);
    setTab("orders");
    setOrderFilter("active");
    setActiveStore(null);
    setProfilePage(null);
  }

  async function copyReferralLink() {
    const referralUrl = `https://pinet.com/ref/${encodeURIComponent(username)}`;
    try {
      if (!navigator.clipboard?.writeText) {
        throw new Error("Clipboard access is unavailable.");
      }
      await navigator.clipboard.writeText(referralUrl);
      setReferralMessage(t("customer.profile.referralCopied"));
    } catch (error) {
      console.error("Could not copy the PiNet referral link:", error);
      setReferralMessage(t("customer.profile.referralCopyFailed"));
    }
  }

  function redeemCustomerCoupon() {
    const result = redeemOmniTokens({
      roleKey: "customer",
      amount: 15,
      rewardType: "free_delivery",
      label: language === "es" ? "Cupón de envío gratis" : "Free delivery coupon",
    });
    setOmniMessage(
      result.ok
        ? t("customer.profile.couponRedeemed")
        : language === "es"
          ? t("customer.profile.couponRedeemFailed")
          : result.message ?? t("customer.profile.couponRedeemFailed"),
    );
  }

  async function shareReview(order: Order) {
    const shareText =
      language === "es"
        ? `Mi pedido ${order.id} llegó con OmniDrop. Compartí tu experiencia en Fireside Forum.`
        : `My order ${order.id} arrived with OmniDrop. Share your experience on Fireside Forum.`;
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
      const atEnd = rail.scrollLeft + rail.clientWidth >= rail.scrollWidth - 8;
      rail.scrollTo({ left: atEnd ? 0 : rail.scrollLeft + step, behavior: "smooth" });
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
    let left = rail.scrollLeft + direction * promoCardStep(rail);
    if (direction === 1 && rail.scrollLeft >= maxScroll - 8) left = 0;
    if (direction === -1 && rail.scrollLeft <= 8) left = maxScroll;
    rail.scrollTo({ left, behavior: "smooth" });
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
    const railLeft = rail.getBoundingClientRect().left;
    const maxScroll = rail.scrollWidth - rail.clientWidth;
    let target = rail.scrollLeft;
    let bestDistance = Number.POSITIVE_INFINITY;
    rail.querySelectorAll("li").forEach((card) => {
      const left = Math.min(
        maxScroll,
        Math.max(0, rail.scrollLeft + card.getBoundingClientRect().left - railLeft),
      );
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
          <span className="mt-0.5 line-clamp-1 text-xs text-white/85">{subtitle}</span>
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
      setCourierOpen(true);
      return;
    }
    setHomeCategory(category);
    setHomeQuery("");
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
                      {language === "es" ? "Verificado KYC" : "KYC verified"}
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
                onClick={() => setActiveStore(store)}
                aria-label={t("customer.browse.openStore").replace("{name}", store.name)}
                className="flex w-full items-start gap-3 px-3 pb-3 pt-3 text-left focus-visible:outline-2 focus-visible:outline-pi-violet-700"
              >
                {/* Below the cover (no negative margin), so the photo never clips it. */}
                <StoreIcon icon={store.icon} className="size-14 rounded-2xl border-2 border-white shadow-sm" />
                <span className="flex min-w-0 flex-1 flex-col pt-0.5">
                  <span className="truncate text-base font-bold text-pi-violet-900">{store.name}</span>
                  <span className="truncate text-sm text-muted-foreground">{store.tagline}</span>
                  <span className="mt-2 flex flex-wrap items-center gap-1.5 text-xs font-semibold">
                    <span className="inline-flex items-center gap-1 rounded-full bg-pi-gold-100 px-2 py-0.5 text-pi-gold-700">
                      <Star className="size-3.5 fill-current" aria-hidden="true" />
                      {STORE_RATINGS[store.id] ?? "4.8"}
                    </span>
                    <span className="inline-flex items-center gap-1 rounded-full bg-secondary px-2 py-0.5 text-secondary-foreground">
                      <Clock className="size-3.5" aria-hidden="true" />
                      ~{delivery.estimate.totalMinutes} min
                    </span>
                    <span className="inline-flex items-center gap-1 rounded-full bg-secondary px-2 py-0.5 text-secondary-foreground">
                      <MapPin className="size-3.5" aria-hidden="true" />
                      {delivery.estimate.distanceKm} km
                    </span>
                    {showDeliveryFee && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-pi-violet-100 px-2 py-0.5 text-pi-violet-700">
                        <Truck className="size-3.5" aria-hidden="true" />
                        <Price amount={delivery.fee} className="text-xs" />
                      </span>
                    )}
                    <span className="text-muted-foreground">
                      {t("customer.browse.items").replace("{count}", String(itemCount))}
                    </span>
                  </span>
                  {isStoreClosed(store.id) ? (
                    <span className="mt-2 w-fit rounded-full bg-pi-violet-100 px-2 py-0.5 text-[11px] font-bold text-pi-violet-700">
                      {language === "es" ? "Cerrado (no recibe pedidos)" : "Closed (not taking orders)"}
                    </span>
                  ) : isStorePaused(store.id) && (
                    <span className="mt-2 w-fit rounded-full bg-pi-gold-100 px-2 py-0.5 text-[11px] font-bold text-pi-gold-700">
                      {language === "es"
                        ? "⏸ Pausado por demanda (no recibe pedidos)"
                        : "⏸ Paused by demand (not taking orders)"}
                    </span>
                  )}
                </span>
                <ChevronRight className="mt-3 size-5 shrink-0 text-muted-foreground" aria-hidden="true" />
              </button>
            </li>
          );
        })}
      </ul>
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
          {language === "es" ? "Locales destacados en tu zona" : "Featured stores near you"}
        </h3>
        <ul className="flex flex-col gap-2">
          {featured.map((store) => (
            <li key={store.placementId}>
              <button
                type="button"
                disabled={isStorePaused(store.id)}
                onClick={() => {
                  setTab("home");
                  setHomeCategory(null);
                  setHomeQuery("");
                  setActiveStore(store);
                }}
                className="flex w-full items-center gap-3 rounded-2xl border border-pi-gold-400/70 bg-pi-gold-100 p-3 text-left disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-pi-violet-700"
              >
                <StoreIcon icon={store.icon} className="size-11 rounded-xl" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-bold text-pi-violet-900">
                    {store.offer?.targetProductName ?? store.name}
                  </span>
                  <span className="block truncate text-xs text-pi-violet-900/75">
                    {store.offer?.targetProductName ? store.name : store.offer?.text || store.tagline}
                  </span>
                </span>
                <span className="flex shrink-0 flex-col items-end gap-1">
                  {placementOfferLabel(store.offer) && (
                    <span className="rounded-full bg-pi-gold-400 px-2 py-0.5 text-[11px] font-extrabold text-pi-violet-900">
                      {placementOfferLabel(store.offer)}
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
                  <h3 className="font-semibold">{getPromotionTitle(promotion)}</h3>
                  <p className="mt-1 inline-flex items-center gap-1 rounded-full bg-pi-gold-100 px-2.5 py-1 text-xs font-bold text-pi-gold-700">
                    <TicketPercent className="size-3.5" aria-hidden="true" />
                    {promotion.kind === "discount"
                      ? t("common.percentOff").replace("{pct}", String(promotion.discountPercent))
                      : t("customer.promotions.freeDelivery")}
                  </p>
                  <Button
                    type="button"
                    size="sm"
                    disabled={!isActorActive(store.id) || isStorePaused(store.id)}
                    aria-pressed={isSelected}
                    onClick={() => {
                      choosePromotion(promotion.id);
                      setTab("home");
                      setHomeCategory(null);
                      setHomeQuery("");
                      setActiveStore(store);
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

  function renderProfilePage(page: ProfilePage) {
    switch (page) {
      case "personal":
        return (
          <div className="rounded-2xl border border-border bg-card p-4">
            <p className="text-sm text-muted-foreground">{t("customer.profile.username")}</p>
            <p className="mt-1 text-lg font-bold">@{username}</p>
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
                aria-pressed={supportIssue === issue.id}
                onClick={() => {
                  setSupportIssue(issue.id);
                  setSupportMessage(null);
                }}
                className={`flex items-center justify-between gap-3 rounded-xl border p-3 text-left text-sm font-semibold ${
                  supportIssue === issue.id
                    ? "border-pi-violet-700 bg-pi-violet-100 text-pi-violet-700"
                    : "border-border bg-card"
                }`}
              >
                <span>
                  <span className="block text-[10px] font-medium uppercase text-muted-foreground">
                    {t(issue.categoryKey)}
                  </span>
                  {t(issue.labelKey)}
                </span>
                <ChevronRight className="size-4 shrink-0" aria-hidden="true" />
              </button>
            ))}
            {supportIssue && (() => {
              const issue = CUSTOMER_HELP_ISSUES.find(
                (item) => item.id === supportIssue,
              );
              if (!issue) return null;
              return (
                <div className="flex flex-col gap-3 rounded-xl border border-border bg-card p-4">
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
              );
            })()}
            {supportMessage && (
              <p role="status" className="rounded-xl bg-pi-violet-100 p-3 text-sm text-pi-violet-700">
                {supportMessage}
              </p>
            )}
            <section aria-labelledby="customer-my-requests" className="mt-2 flex flex-col gap-2">
              <h3 id="customer-my-requests" className="font-semibold">
                {language === "es" ? "Mis reclamos" : "My requests"} ({customerTickets.length})
              </h3>
              <p className="text-xs text-muted-foreground">
                {language === "es"
                  ? "Estado de lo que enviaste y respuestas de Soporte."
                  : "Status of what you sent and answers from Support."}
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
      case "addresses":
        return (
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
        );
      case "favorites":
        return renderStoreList(
          activeStores.filter((store) => favorites.includes(store.id)),
        );
      case "wallet":
        return (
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
              <Button
                type="button"
                onClick={topUp}
                className="mt-4 w-full bg-pi-violet-700 text-white hover:bg-pi-violet-600"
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
                <CircleDollarSign className="size-8 text-pi-gold-400" aria-hidden="true" />
              </div>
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
                className="mt-3 w-full bg-pi-violet-700 text-white hover:bg-pi-violet-600"
              >
                {t("customer.profile.redeemFreeDelivery")}
              </Button>
              {omniMessage && (
                <p role="status" className="mt-2 text-sm text-pi-violet-700">
                  {omniMessage}
                </p>
              )}
            </section>
            <section className="rounded-2xl bg-pi-violet-100 p-4">
              <h3 className="font-semibold">{t("customer.profile.dexTitle")}</h3>
              <p className="mt-1 text-sm text-muted-foreground">
                {t("customer.profile.dexDescription")}
              </p>
            </section>
            <section className="rounded-2xl border border-border bg-card p-4">
              <h3 className="font-semibold">{t("customer.profile.referralTitle")}</h3>
              <p className="mt-1 break-all text-xs text-muted-foreground">
                https://pinet.com/ref/{encodeURIComponent(username)}
              </p>
              <Button
                type="button"
                variant="outline"
                onClick={copyReferralLink}
                className="mt-3 w-full"
              >
                <Copy className="size-4" aria-hidden="true" />
                {t("customer.profile.copyReferral")}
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
                onChange={(event) => setNotificationsEnabled(event.target.checked)}
                className="size-5 accent-pi-violet-700"
              />
            </label>
            {myOrders.length === 0 ? (
              <p className="rounded-xl bg-secondary/60 p-4 text-sm text-muted-foreground">
                {t("customer.profile.noNotifications")}
              </p>
            ) : (
              myOrders.slice(0, 5).map((order) => (
                <div key={order.id} className="flex items-center gap-3 rounded-xl border border-border bg-card p-3">
                  <Bell className="size-4 shrink-0 text-pi-violet-700" aria-hidden="true" />
                  <p className="text-sm">
                    {t("customer.profile.orderUpdate")
                      .replace("{id}", order.id)
                      .replace("{status}", t(`status.${order.status}`))}
                  </p>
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
            <p className="mt-3 text-xs font-semibold text-pi-violet-700">Independent application compatible with Pi Network</p>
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
        <div>
          <h2 id="customer-orders-title" className="text-2xl font-bold text-pi-violet-700">
            {t("customer.ordersTitle")}
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">{t("customer.orders.subtitle")}</p>
        </div>
        <div className="grid grid-cols-3 gap-1 rounded-xl bg-pi-violet-100 p-1" role="group" aria-label={t("customer.orders.filtersLabel")}>
          {filterOptions.map((filter) => (
            <button
              key={filter}
              type="button"
              aria-pressed={orderFilter === filter}
              onClick={() => setOrderFilter(filter)}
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
        {orderActionMessage && (
          <p role="status" className="rounded-xl bg-pi-violet-100 px-4 py-3 text-sm text-pi-violet-700">
            {orderActionMessage}
          </p>
        )}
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
        ) : (
          filteredOrders.map((order) => (
            <OrderCard
              key={order.id}
              order={order}
              showCustomer={false}
              accent="pi"
              showCustomerTracking={orderFilter === "active"}
              customerReceipt
              footer={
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
              }
            />
          ))
        )}
      </section>
    );
  }

  function renderProfile() {
    if (profilePage) {
      return (
        <section className="flex flex-col gap-4">
          <Button
            type="button"
            variant="ghost"
            onClick={() => setProfilePage(null)}
            className="-ml-2 w-fit gap-1 text-pi-violet-700"
          >
            <ArrowLeft className="size-4" aria-hidden="true" />
            {t("customer.profile.back")}
          </Button>
          <h2 className="text-2xl font-bold text-pi-violet-700">
            {t(`customer.profile.pages.${profilePage}`)}
          </h2>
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
        <div>
          <h2 className="text-2xl font-bold text-pi-violet-700">
            {t("customer.profile.greeting").replace("{username}", username)}
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">{t("customer.profile.subtitle")}</p>
        </div>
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
        {storageError && (
          <p role="status" className="rounded-xl bg-pi-gold-100 p-3 text-sm text-pi-gold-700">
            {t("customer.profile.storageError")}
          </p>
        )}
      </section>
    );
  }

  const homeStores = activeStores.filter((store) =>
    homeQuery.trim()
      ? matchesSearch(store, homeQuery, products, getStoreCategoryLabels(store, t))
      : homeCategory
        ? storeInHomeCategory(store, homeCategory)
        : false,
  );
  const superStores = activeStores.filter(
    (store) =>
      matchesSuperCategory(store, superCategory) &&
      matchesSearch(store, superQuery, products, getStoreCategoryLabels(store, t)),
  );
  const selectedHomeCategory = homeCategory && isHomeCategory(homeCategory)
    ? t(`customer.categories.${homeCategory}`)
    : "";

  return (
    <div className="flex flex-col gap-5">
      {tab === "home" && (
        <header className="-mx-4 -mt-5 rounded-b-[24px] border-b-2 border-pi-gold-400/50 bg-linear-to-b from-pi-violet-900 via-pi-violet-900 to-pi-violet-700 px-4 pb-3 pt-2 text-white shadow-lg">
          <div className="flex items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => openProfilePage("addresses")}
              className="flex min-w-0 items-center gap-2 text-left"
            >
              <MapPin className="size-5 shrink-0 text-pi-gold-400" aria-hidden="true" />
              {/* Two lines: label + city coverage, then the address. */}
              <span className="min-w-0">
                <span className="block truncate text-[11px] leading-tight text-white/75">
                  {t("customer.home.deliveryTo")} ·{" "}
                  {language === "es"
                    ? `${ACTIVE_CITY.name} (hasta ${ACTIVE_CITY.maxRadiusKm} km del centro)`
                    : `${ACTIVE_CITY.name} (up to ${ACTIVE_CITY.maxRadiusKm} km from the center)`}
                </span>
                <span className="block max-w-48 truncate text-sm font-semibold leading-snug">{deliveryAddress}</span>
              </span>
              <ChevronRight className="size-4 shrink-0" aria-hidden="true" />
            </button>
            <div className="flex shrink-0 items-center gap-2">
              <button
                type="button"
                onClick={() => openProfilePage("help")}
                aria-label={t("customer.profile.helpTitle")}
                className="relative flex size-9 items-center justify-center rounded-full bg-white/10 hover:bg-white/20"
              >
                <Headphones className="size-5" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => openProfilePage("notifications")}
                aria-label={t("customer.home.notifications")}
                className="relative flex size-9 items-center justify-center rounded-full bg-white/10 hover:bg-white/20"
              >
                <Bell className="size-5" aria-hidden="true" />
                {notificationsEnabled && myOrders.length > 0 && (
                  <span className="absolute right-1 top-1 size-2 rounded-full bg-pi-gold-400" />
                )}
              </button>
              <button
                type="button"
                onClick={() => setCartOpen(true)}
                aria-label={t("customer.home.openCart")}
                className="relative flex size-9 items-center justify-center rounded-full bg-white/10 hover:bg-white/20"
              >
                <ShoppingCart className="size-5" aria-hidden="true" />
                {cartCount > 0 && (
                  <span className="absolute -right-1 -top-1 flex size-5 items-center justify-center rounded-full bg-pi-gold-400 text-[10px] font-bold text-pi-violet-900">
                    {cartCount}
                  </span>
                )}
              </button>
            </div>
          </div>
          <label className="mt-2.5 flex items-center gap-2 rounded-2xl bg-white px-3.5 py-2 text-pi-violet-700 shadow-sm">
            <Search className="size-5 shrink-0" aria-hidden="true" />
            <input
              value={homeQuery}
              onChange={(event) => {
                setHomeQuery(event.target.value);
                setHomeCategory(null);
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
            onClick={() => {
              setCourierError(null);
              setCourierOpen(true);
            }}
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
                <span className="block truncate text-sm font-bold leading-tight text-[#1C140A]">
                  {t("customer.courier.title")}
                </span>
                <span className="block truncate text-xs font-medium leading-tight text-[#1C140A]">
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
                <span className="min-w-0 flex-1 truncate text-left">{t("customer.home.joinRider")}</span>
                <ChevronRight className="size-3.5 shrink-0 text-[#E3B774] transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => setRole("merchant")}
                className="group flex min-w-0 items-center gap-1.5 rounded-xl border border-pi-gold-400/65 bg-[#154036]/90 px-2.5 py-2 text-xs font-semibold text-white shadow-sm shadow-black/20 transition-colors hover:border-pi-gold-400 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#FCE6BC]"
              >
                <StoreIconLucide className="size-4 shrink-0 text-[#F3D49B]" aria-hidden="true" />
                <span className="min-w-0 flex-1 truncate text-left">{t("customer.home.joinMerchant")}</span>
                <ChevronRight className="size-3.5 shrink-0 text-[#E3B774] transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
              </button>
          </div>
        </header>
      )}

      {tab === "home" && !activeStore && !homeQuery.trim() && !homeCategory && <PilotGuide />}

      {tab === "home" && (
        activeStore ? (
          <StoreMenu
            store={activeStore}
            deliveryAddress={deliveryAddress}
            onBack={() => setActiveStore(null)}
          />
        ) : homeQuery.trim() || homeCategory ? (
          <section className="flex flex-col gap-3">
            <Button
              type="button"
              variant="ghost"
              onClick={() => {
                setHomeQuery("");
                setHomeCategory(null);
              }}
              className="-ml-2 w-fit gap-1 text-pi-violet-700"
            >
              <ArrowLeft className="size-4" aria-hidden="true" />
              {t("customer.browse.back")}
            </Button>
            <h2 className="text-xl font-bold text-pi-violet-700">
              {homeQuery.trim()
                ? t("customer.browse.searchResults")
                : selectedHomeCategory}
            </h2>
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
            <section aria-labelledby="customer-cravings-title" className="-mx-4">
              <div className="ml-[4%] flex flex-col gap-2 rounded-l-[2rem] border-y border-l border-pi-gold-400/35 bg-pi-violet-900 py-3 pl-3 text-white shadow-md">
                <div className="flex items-center justify-between gap-3 pl-1 pr-4">
                  <h2 id="customer-cravings-title" className="text-lg font-extrabold text-white">
                    {language === "es" ? "Promos y antojos Pi" : "Pi deals and cravings"}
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
                              ? language === "es" ? "Promoción anterior" : "Previous promotion"
                              : language === "es" ? "Siguiente promoción" : "Next promotion"
                          }
                          onClick={() => scrollPromoRail(direction)}
                          className="flex size-8 items-center justify-center rounded-full border border-pi-gold-400 bg-white/10 text-pi-gold-400 shadow-sm transition-colors hover:bg-white/20 active:scale-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pi-gold-400"
                        >
                          <ArrowIcon className="size-4" aria-hidden="true" />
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
                          badge: placementOfferLabel(placement.offer) ?? (language === "es" ? "★ Destacado" : "★ Featured"),
                          // One product: its name, with the store below. Whole store: name + optional text.
                          title: placement.offer?.targetProductName
                            ? placement.offer.targetProductName
                            : placement.offer?.text
                              ? `${heroStore.name} · ${placement.offer.text}`
                              : heroStore.name,
                          subtitle: placement.offer?.targetProductName ? heroStore.name : heroStore.tagline,
                          disabled: isStorePaused(heroStore.id),
                          onClick: () => {
                            if (offerPromotionId && approvedPromotions.some((promotion) => promotion.id === offerPromotionId)) {
                              choosePromotion(offerPromotionId);
                            }
                            setHomeCategory(null);
                            setHomeQuery("");
                            setActiveStore(heroStore);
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
                          badge: language === "es" ? "Merienda" : "Afternoon snack",
                          title: language === "es" ? "Café + croissant" : "Coffee + croissant",
                          subtitle: bakery.name,
                          disabled: !isActorActive(bakery.id) || isStorePaused(bakery.id),
                          onClick: () => {
                            setHomeCategory(null);
                            setHomeQuery("");
                            setActiveStore(bakery);
                          },
                        })}
                      </li>
                    );
                  })()}
                  <li className="w-[82%] shrink-0 snap-start">
                    {renderPromoCard({
                      photo: PROMO_PHOTOS.omniBonus,
                      theme: CATEGORY_THEMES.icecream,
                      badge: "+5 $OMNI",
                      title: language === "es" ? "Bono pagando con Pi" : "Bonus paying with Pi",
                      subtitle:
                        language === "es"
                          ? "+5 por pedido entregado · +10 en Mandados Express"
                          : "+5 per delivered order · +10 on Express errands",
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
                        subtitle: language === "es" ? "Antojo del día" : "Today's craving",
                        onClick: () => openCategory(craving.category),
                      })}
                    </li>
                  ))}
                </ul>
              </div>
            </section>
            </div>

            {/* Food categories with an even height: all five tiles share the
                same row height (Helados is a thin panorama, not a giant
                block). Supermercados follows as a thin panoramic banner. */}
            <section aria-labelledby="customer-categories-title" className="flex flex-col gap-3">
              {/* One compact line: the subtitle was removed to show more categories. */}
              <h2 id="customer-categories-title" className="truncate text-lg font-extrabold text-pi-violet-900">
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
                {language === "es" ? "¿Necesitás farmacia o envíos?" : "Need a pharmacy or a delivery?"}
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

      {tab === "super" && (
        activeStore ? (
          <StoreMenu
            store={activeStore}
            deliveryAddress={deliveryAddress}
            onBack={() => setActiveStore(null)}
          />
        ) : (
          <section className="flex flex-col gap-4">
            <div>
              <h2 className="text-2xl font-bold text-pi-violet-700">{t("customer.super.title")}</h2>
              <p className="mt-1 text-sm text-muted-foreground">{t("customer.super.subtitle")}</p>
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
        )
      )}

      {tab === "promotions" && (
        <section className="flex flex-col gap-4">
          <div className="rounded-2xl bg-pi-violet-700 p-5 text-white">
            <p className="text-sm text-white/75">{t("customer.promotions.eyebrow")}</p>
            <h2 className="mt-1 text-2xl font-bold">{t("customer.promotions.title")}</h2>
            <p className="mt-2 text-sm text-white/85">{t("customer.promotions.subtitle")}</p>
          </div>
          {renderFeaturedPromoStores()}
          {renderPromotions()}
        </section>
      )}

      {tab === "orders" && (
        <>
          {justPlaced && (
            <p role="status" className="rounded-xl bg-pi-violet-100 px-4 py-3 text-sm text-pi-violet-700">
              <Check className="mr-2 inline size-4" aria-hidden="true" />
              {t("customer.orderPlaced")}
            </p>
          )}
          {renderOrders()}
        </>
      )}

      {tab === "profile" && renderProfile()}

      {cartCount > 0 && (
        <div className="fixed inset-x-0 bottom-[var(--omni-nav-offset)] z-30 px-4">
          <Button
            type="button"
            onClick={() => setCartOpen(true)}
            className="mx-auto flex h-14 w-full max-w-md items-center justify-between rounded-2xl bg-pi-violet-700 px-5 text-white shadow-lg hover:bg-pi-violet-600"
          >
            <span className="flex items-center gap-2">
              <ShoppingCart className="size-5" aria-hidden="true" />
              {t("customer.cartButton")} ({cartCount})
            </span>
            <Price amount={cartSubtotal} className="text-white" />
          </Button>
        </div>
      )}

      <CartSheet
        open={cartOpen}
        onOpenChange={setCartOpen}
        deliveryAddress={deliveryAddress}
        onDeliveryAddressChange={setDeliveryAddress}
        customerPhone={customerPhone}
        phoneField={phoneField}
        selectedPromotion={
          selectedPromotion
            ? { ...selectedPromotion, title: getPromotionTitle(selectedPromotion) }
            : null
        }
        availablePromotions={cartPromotions.map((promotion) => ({
          ...promotion,
          title: getPromotionTitle(promotion),
        }))}
        onSelectPromotion={choosePromotion}
        onRemovePromotion={() => {
          // Manual "Remove": no auto-apply again while the cart keeps these stores.
          setSelectedPromotionId(null);
          setPromotionSource("manual");
          setPromotionDismissedFor(cartStoreKey);
        }}
        onPlaced={() => {
          setJustPlaced(true);
          setTab("orders");
          setOrderFilter("active");
          setActiveStore(null);
          setSelectedPromotionId(null);
          setPromotionSource("manual");
          setPromotionDismissedFor(null);
        }}
      />

      <Sheet
        open={courierOpen}
        onOpenChange={(open) => {
          setCourierOpen(open);
          if (!open) setCourierError(null);
        }}
      >
        <SheetContent
          side="bottom"
          className="mx-auto max-h-[88dvh] max-w-md overflow-y-auto rounded-t-3xl p-4 pb-[calc(1rem+var(--omni-bottom-safe))]"
        >
          <SheetHeader className="p-0 pr-8 text-left">
            <SheetTitle className="flex items-center gap-2 text-pi-violet-700">
              <Package className="size-5" aria-hidden="true" />
              {t("customer.courier.title")}
            </SheetTitle>
            <SheetDescription>{t("customer.courier.description")}</SheetDescription>
          </SheetHeader>
          <div className="mt-4 flex flex-col gap-3">
            <label className="text-sm font-medium">
              {t("customer.courier.pickup")}
              <input
                value={courierPickupAddress}
                onChange={(event) => setCourierPickupAddress(event.target.value)}
                maxLength={160}
                placeholder={`${language === "es" ? "Ej." : "e.g."} ${ACTIVE_CITY.zones[1].name}, ${ACTIVE_CITY.name}`}
                className="mt-1 w-full rounded-xl border border-border bg-background px-3 py-3"
              />
            </label>
            <label className="text-sm font-medium">
              {t("customer.courier.dropoff")}
              <input
                value={courierDropoffAddress}
                onChange={(event) => setCourierDropoffAddress(event.target.value)}
                maxLength={160}
                placeholder={`${language === "es" ? "Ej." : "e.g."} ${ACTIVE_CITY.zones[0].name}, ${ACTIVE_CITY.name}`}
                className="mt-1 w-full rounded-xl border border-border bg-background px-3 py-3"
              />
            </label>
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
            <label className="text-sm font-medium">
              {t("customer.courier.distance")}
              <input
                type="number"
                min="0.1"
                max="100"
                step="0.1"
                value={courierDistance}
                onChange={(event) => setCourierDistance(event.target.value)}
                className="mt-1 w-full rounded-xl border border-border bg-background px-3 py-3"
              />
              <span className="mt-1 block text-xs text-muted-foreground">
                {t("customer.courier.distanceNote")}
              </span>
            </label>
            <div className="rounded-xl bg-pi-violet-100 p-3">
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
                  {language === "es"
                    ? "Los cupones $OMNI todavía no se usan con pagos reales: los conservás para más adelante."
                    : "$OMNI coupons are not used with real payments yet: you keep them for later."}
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
              {/* Same reward as the card, recalculated with the distance typed here. */}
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
              disabled={!configReady || courierFee <= 0 || courierQuoting}
              aria-busy={courierQuoting}
              onClick={() => void submitCourierOrder()}
              className="bg-pi-violet-700 text-white hover:bg-pi-violet-600"
            >
              {t("customer.courier.request")}
            </Button>
          </div>
        </SheetContent>
      </Sheet>

      <nav
        aria-label={t("customer.navLabel")}
        className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-card pb-[var(--omni-bottom-safe)]"
      >
        <ul className="mx-auto grid max-w-md grid-cols-5 gap-1 px-2 py-1.5">
          {CUSTOMER_TABS.map(({ id, labelKey, Icon }) => (
            <li key={id}>
              <button
                type="button"
                onClick={() => chooseTab(id)}
                aria-current={tab === id ? "page" : undefined}
                className={`flex min-h-14 w-full flex-col items-center justify-center gap-1 rounded-xl text-[10px] font-semibold ${
                  tab === id
                    ? "bg-pi-violet-700 text-white"
                    : "text-muted-foreground hover:bg-pi-violet-100"
                }`}
              >
                <Icon className="size-5" aria-hidden="true" />
                <span className="leading-none">{t(labelKey)}</span>
              </button>
            </li>
          ))}
        </ul>
      </nav>
    </div>
  );
}
