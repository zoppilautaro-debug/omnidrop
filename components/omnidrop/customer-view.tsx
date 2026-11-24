"use client";

import { useEffect, useState } from "react";
import {
  ArrowLeft,
  Bell,
  Check,
  ChevronRight,
  Clock,
  Coffee,
  Heart,
  Home,
  IceCream2,
  Info,
  MapPin,
  Plus,
  ReceiptText,
  Search,
  ShoppingBasket,
  ShoppingCart,
  Star,
  Store as StoreIconLucide,
  Tag,
  TicketPercent,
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
import { StoreMenu } from "@/components/omnidrop/store-menu";
import { usePiAuth } from "@/contexts/pi-auth-context";
import { usePlatformConfig } from "@/contexts/platform-config-context";
import { useMerchantOperations } from "@/contexts/merchant-operations-context";
import { useTranslation } from "@/lib/i18n";
import {
  DEMO_DISTANCE_KM,
  STORES,
  decodeItems,
  getProduct,
  type Order,
  type Store,
} from "@/lib/omnidrop/data";
import { calculateRiderFee } from "@/lib/omnidrop/financials";
import { useOmnidrop } from "@/lib/omnidrop/store";

type CustomerTab = "home" | "super" | "promotions" | "orders" | "profile";
type HomeCategory = "restaurants" | "supermarket" | "kiosks" | "drinks" | "iceCream" | "coffee";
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

const ADDRESS_KEY = "omnidrop_delivery_address";
const FAVORITES_KEY = "omnidrop_customer_favorites";
const NOTIFICATIONS_KEY = "omnidrop_customer_notifications";
const DEFAULT_ADDRESS = "56 Birch Avenue";
const PROMOTED_PRODUCT_IDS = ["gl-1", "rb-3", "rx-2", "sg-1"];
const PROMOTION_PERCENT = 15;
const STORE_RATINGS: Record<string, string> = {
  greenleaf: "4.9",
  cornerrx: "4.7",
  risebake: "4.8",
  pawsome: "4.9",
  sparkgear: "4.6",
};
const HOME_CATEGORY_STORES: Record<HomeCategory, string[]> = {
  restaurants: ["risebake"],
  supermarket: ["greenleaf"],
  kiosks: ["cornerrx", "sparkgear"],
  drinks: ["greenleaf", "risebake"],
  iceCream: [],
  coffee: ["risebake"],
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

const HOME_CATEGORIES: {
  id: HomeCategory;
  labelKey: string;
  Icon: typeof Coffee;
  featured?: boolean;
}[] = [
  { id: "restaurants", labelKey: "customer.categories.restaurants", Icon: StoreIconLucide, featured: true },
  { id: "supermarket", labelKey: "customer.categories.supermarket", Icon: ShoppingBasket, featured: true },
  { id: "kiosks", labelKey: "customer.categories.kiosks", Icon: TicketPercent },
  { id: "drinks", labelKey: "customer.categories.drinks", Icon: ShoppingBasket },
  { id: "iceCream", labelKey: "customer.categories.iceCream", Icon: IceCream2 },
  { id: "coffee", labelKey: "customer.categories.coffee", Icon: Coffee },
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
  return value in HOME_CATEGORY_STORES;
}

function matchesSearch(
  store: Store,
  query: string,
  products: readonly { storeId: string; name: string }[],
): boolean {
  const search = query.trim().toLocaleLowerCase();
  if (!search) return true;
  return (
    [store.name, store.category, store.tagline].some((value) =>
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
  if (category === "supermarkets" || category === "fruits") {
    return store.id === "greenleaf";
  }
  if (category === "drinks") return store.id === "greenleaf" || store.id === "risebake";
  return store.id === "cornerrx" || store.id === "sparkgear";
}

export function CustomerView() {
  const { cart, cartCount, orders, balance, setQty, topUp, setRole } = useOmnidrop();
  const { user } = usePiAuth();
  const { t } = useTranslation();
  const { config, isActorActive } = usePlatformConfig();
  const { products, getStoreDetails } = useMerchantOperations();
  const [tab, setTab] = useState<CustomerTab>("home");
  const [activeStore, setActiveStore] = useState<Store | null>(null);
  const [cartOpen, setCartOpen] = useState(false);
  const [justPlaced, setJustPlaced] = useState(false);
  const [homeQuery, setHomeQuery] = useState("");
  const [superQuery, setSuperQuery] = useState("");
  const [superCategory, setSuperCategory] = useState<SuperCategory>("all");
  const [homeCategory, setHomeCategory] = useState<HomeCategory | null>(null);
  const [orderFilter, setOrderFilter] = useState<OrderFilter>("active");
  const [profilePage, setProfilePage] = useState<ProfilePage | null>(null);
  const [deliveryAddress, setDeliveryAddress] = useState(DEFAULT_ADDRESS);
  const [favorites, setFavorites] = useState<string[]>([]);
  const [notificationsEnabled, setNotificationsEnabled] = useState(true);
  const [preferencesReady, setPreferencesReady] = useState(false);
  const [storageError, setStorageError] = useState(false);

  const myOrders = orders.filter((order) => order.mine);
  const activeStores = STORES.flatMap((baseStore) => {
    const store = getStoreDetails(baseStore.id);
    return store && isActorActive(store.id) ? [store] : [];
  });
  const cartSubtotal = Object.entries(cart).reduce(
    (sum, [id, qty]) => sum + (getProduct(id, products)?.price ?? 0) * qty,
    0,
  );
  const deliveryFee = calculateRiderFee(DEMO_DISTANCE_KM, config);
  const username = user?.username ?? "demo";

  useEffect(() => {
    try {
      const savedAddress = window.localStorage.getItem(ADDRESS_KEY);
      if (savedAddress?.trim()) setDeliveryAddress(savedAddress);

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
      setStorageError(false);
    } catch (error) {
      console.error("Could not save customer preferences:", error);
      setStorageError(true);
    }
  }, [deliveryAddress, favorites, notificationsEnabled, preferencesReady]);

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

  function openCategory(category: HomeCategory) {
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

    return (
      <ul className="flex flex-col gap-3">
        {stores.map((store) => {
          const itemCount = products.filter((product) => product.storeId === store.id).length;
          const isFavorite = favorites.includes(store.id);
          return (
            <li
              key={store.id}
              className="rounded-2xl border border-border bg-card p-3 shadow-sm"
            >
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => setActiveStore(store)}
                  aria-label={t("customer.browse.openStore").replace("{name}", store.name)}
                  className="flex min-w-0 flex-1 items-center gap-3 rounded-xl text-left focus-visible:outline-2 focus-visible:outline-[#593B8B]"
                >
                  <StoreIcon icon={store.icon} accent="pi" />
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate font-semibold">{store.name}</span>
                    <span className="truncate text-sm text-muted-foreground">
                      {store.tagline}
                    </span>
                    <span className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                      <span className="inline-flex items-center gap-1">
                        <Star className="size-3.5 fill-[#FBB44A] text-[#FBB44A]" aria-hidden="true" />
                        {STORE_RATINGS[store.id] ?? "4.8"}
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <Clock className="size-3.5" aria-hidden="true" />
                        {store.eta}
                      </span>
                      <span>{t("customer.browse.items").replace("{count}", String(itemCount))}</span>
                    </span>
                    {showDeliveryFee && (
                      <span className="mt-1 text-xs text-[#593B8B]">
                        {t("customer.browse.delivery")} <Price amount={deliveryFee} />
                      </span>
                    )}
                  </span>
                  <ChevronRight className="size-5 shrink-0 text-muted-foreground" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() => toggleFavorite(store.id)}
                  aria-label={
                    isFavorite
                      ? t("customer.profile.removeFavorite")
                      : t("customer.profile.addFavorite")
                  }
                  aria-pressed={isFavorite}
                  className="flex size-10 shrink-0 items-center justify-center rounded-full text-[#593B8B] hover:bg-[#F3EFF8] focus-visible:outline-2 focus-visible:outline-[#593B8B]"
                >
                  <Heart
                    className="size-5"
                    fill={isFavorite ? "#593B8B" : "none"}
                    aria-hidden="true"
                  />
                </button>
              </div>
            </li>
          );
        })}
      </ul>
    );
  }

  function renderPromotions() {
    const promotions = PROMOTED_PRODUCT_IDS.flatMap((id) => {
      const product = getProduct(id, products);
      const store = product ? getStoreDetails(product.storeId) : undefined;
      return product && store ? [{ product, store }] : [];
    });

    return (
      <ul className="flex flex-col gap-3">
        {promotions.map(({ product, store }) => {
          const referencePrice = product.price / (1 - PROMOTION_PERCENT / 100);
          const productName = product.id.startsWith("custom-")
            ? product.name
            : t(`customer.catalog.products.${product.id}.name`);
          return (
            <li
              key={product.id}
              className="overflow-hidden rounded-2xl border border-[#FBB44A]/60 bg-card shadow-sm"
            >
              <div className="flex items-start justify-between gap-3 p-4">
                <div className="flex min-w-0 gap-3">
                  <StoreIcon icon={store.icon} accent="pi" className="size-12 shrink-0" />
                  <div className="min-w-0">
                    <p className="truncate text-xs text-muted-foreground">{store.name}</p>
                    <h3 className="font-semibold">{productName}</h3>
                    <p className="text-sm text-muted-foreground">
                      {product.id.startsWith("custom-")
                        ? product.unit
                        : t(`customer.catalog.products.${product.id}.unit`)}
                    </p>
                    <div className="mt-2 flex flex-wrap items-baseline gap-x-2">
                      <span className="rounded-md bg-[#FBB44A] px-2 py-0.5 text-xs font-extrabold text-[#30200A]">
                        {PROMOTION_PERCENT}% OFF
                      </span>
                      <Price amount={referencePrice} className="text-xs text-muted-foreground line-through" />
                      <Price amount={product.price} className="text-sm text-[#593B8B]" />
                    </div>
                    <p className="mt-1 text-[10px] text-muted-foreground">
                      {t("customer.promotions.referencePrice")}
                    </p>
                  </div>
                </div>
                <Button
                  type="button"
                  size="icon"
                  disabled={!isActorActive(store.id)}
                  onClick={() =>
                    setQty(product.id, (cart[product.id] ?? 0) + 1)
                  }
                  aria-label={t("customer.browse.addItem").replace("{name}", productName)}
                  className="size-10 shrink-0 rounded-full bg-[#593B8B] text-white hover:bg-[#4b3075]"
                >
                  <Plus className="size-5" aria-hidden="true" />
                </Button>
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
          <div className="rounded-2xl bg-[#593B8B] p-5 text-white shadow-md">
            <Star className="mb-3 size-8 text-[#FBB44A]" aria-hidden="true" />
            <h3 className="text-xl font-bold">OmniDrop Plus</h3>
            <p className="mt-2 text-sm text-white/85">{t("customer.profile.plusDescription")}</p>
            <p className="mt-4 rounded-xl bg-white/10 p-3 text-sm">{t("customer.profile.plusDemo")}</p>
          </div>
        );
      case "help":
        return (
          <div className="rounded-2xl border border-border bg-card p-4">
            <h3 className="font-semibold">{t("customer.profile.helpTitle")}</h3>
            <p className="mt-2 text-sm text-muted-foreground">{t("customer.profile.helpDescription")}</p>
            <button
              type="button"
              onClick={() => openProfilePage("notifications")}
              className="mt-4 inline-flex items-center gap-2 font-semibold text-[#593B8B]"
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
              className="mt-2 w-full rounded-xl border border-border bg-background px-3 py-3 text-sm focus:outline-none focus:ring-2 focus:ring-[#593B8B]"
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
          <div className="rounded-2xl border border-border bg-card p-4">
            <div className="flex items-center gap-3">
              <div className="flex size-12 items-center justify-center rounded-full bg-[#F3EFF8] text-[#593B8B]">
                <Wallet className="size-6" aria-hidden="true" />
              </div>
              <div>
                <p className="text-sm text-muted-foreground">{t("customer.profile.testBalance")}</p>
                <Price amount={balance} className="text-lg text-[#593B8B]" />
              </div>
            </div>
            <p className="mt-3 text-xs text-muted-foreground">{t("customer.profile.walletDemoNote")}</p>
            <Button
              type="button"
              onClick={topUp}
              className="mt-4 w-full bg-[#593B8B] text-white hover:bg-[#4b3075]"
            >
              {t("customer.profile.addTestPi")}
            </Button>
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
                className="size-5 accent-[#593B8B]"
              />
            </label>
            {myOrders.length === 0 ? (
              <p className="rounded-xl bg-secondary/60 p-4 text-sm text-muted-foreground">
                {t("customer.profile.noNotifications")}
              </p>
            ) : (
              myOrders.slice(0, 5).map((order) => (
                <div key={order.id} className="flex items-center gap-3 rounded-xl border border-border bg-card p-3">
                  <Bell className="size-4 shrink-0 text-[#593B8B]" aria-hidden="true" />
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
      return false;
    });
    const filterOptions: OrderFilter[] = ["active", "delivered", "cancelled"];

    return (
      <section aria-labelledby="customer-orders-title" className="flex flex-col gap-4">
        <div>
          <h2 id="customer-orders-title" className="text-2xl font-bold text-[#593B8B]">
            {t("customer.ordersTitle")}
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">{t("customer.orders.subtitle")}</p>
        </div>
        <div className="grid grid-cols-3 gap-1 rounded-xl bg-[#F3EFF8] p-1" role="group" aria-label={t("customer.orders.filtersLabel")}>
          {filterOptions.map((filter) => (
            <button
              key={filter}
              type="button"
              aria-pressed={orderFilter === filter}
              onClick={() => setOrderFilter(filter)}
              className={`rounded-lg px-2 py-2 text-xs font-semibold ${
                orderFilter === filter
                  ? "bg-[#593B8B] text-white shadow-sm"
                  : "text-[#593B8B]"
              }`}
            >
              {t(`customer.orders.filters.${filter}`)}
            </button>
          ))}
        </div>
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
                className="bg-[#593B8B] text-white hover:bg-[#4b3075]"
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
              footer={
                <div className="flex flex-col gap-3">
                  <OrderSettlement order={order} role="customer" />
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => addOrderAgain(order)}
                    className="w-full border-[#593B8B] text-[#593B8B] hover:bg-[#F3EFF8]"
                  >
                    <ShoppingBasket className="size-4" aria-hidden="true" />
                    {t("customer.orders.repeat")}
                  </Button>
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
            className="-ml-2 w-fit gap-1 text-[#593B8B]"
          >
            <ArrowLeft className="size-4" aria-hidden="true" />
            {t("customer.profile.back")}
          </Button>
          <h2 className="text-2xl font-bold text-[#593B8B]">
            {t(`customer.profile.pages.${profilePage}`)}
          </h2>
          {storageError && (
            <p role="status" className="rounded-xl bg-[#FFF4DE] p-3 text-sm text-[#5C3D00]">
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
          <h2 className="text-2xl font-bold text-[#593B8B]">
            {t("customer.profile.greeting").replace("{username}", username)}
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">{t("customer.profile.subtitle")}</p>
        </div>
        <button
          type="button"
          onClick={() => openProfilePage("plus")}
          className="rounded-2xl bg-[#593B8B] p-5 text-left text-white shadow-md"
        >
          <span className="flex items-center justify-between">
            <span className="text-xl font-bold">OmniDrop Plus</span>
            <Star className="size-6 text-[#FBB44A]" aria-hidden="true" />
          </span>
          <span className="mt-2 block text-sm text-white/85">{t("customer.profile.plusDescription")}</span>
        </button>
        <div className="grid grid-cols-2 gap-3">
          {PROFILE_QUICK_LINKS.map(({ page, labelKey, Icon }) => (
            <button
              key={page}
              type="button"
              onClick={() => openProfilePage(page)}
              className="flex min-h-24 flex-col items-start justify-between rounded-2xl border border-border bg-card p-4 text-left shadow-sm hover:border-[#593B8B]/40"
            >
              <Icon className="size-5 text-[#593B8B]" aria-hidden="true" />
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
              className="flex w-full items-center gap-3 border-b border-border p-4 text-left last:border-0 hover:bg-[#F8F6FB]"
            >
              <Icon className="size-5 text-[#593B8B]" aria-hidden="true" />
              <span className="flex-1 font-medium">{t(labelKey)}</span>
              <ChevronRight className="size-4 text-muted-foreground" aria-hidden="true" />
            </button>
          ))}
          <button
            type="button"
            onClick={() => setRole("merchant")}
            className="flex w-full items-center gap-3 border-b border-border p-4 text-left hover:bg-[#F8F6FB]"
          >
            <StoreIconLucide className="size-5 text-[#593B8B]" aria-hidden="true" />
            <span className="flex-1 font-medium">{t("customer.profile.registerBusiness")}</span>
            <ChevronRight className="size-4 text-muted-foreground" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => setRole("rider")}
            className="flex w-full items-center gap-3 p-4 text-left hover:bg-[#F8F6FB]"
          >
            <ShoppingBasket className="size-5 text-[#593B8B]" aria-hidden="true" />
            <span className="flex-1 font-medium">{t("customer.profile.beRider")}</span>
            <ChevronRight className="size-4 text-muted-foreground" aria-hidden="true" />
          </button>
        </div>
        {storageError && (
          <p role="status" className="rounded-xl bg-[#FFF4DE] p-3 text-sm text-[#5C3D00]">
            {t("customer.profile.storageError")}
          </p>
        )}
      </section>
    );
  }

  const homeStores = activeStores.filter((store) =>
    homeQuery.trim()
      ? matchesSearch(store, homeQuery, products)
      : homeCategory
        ? HOME_CATEGORY_STORES[homeCategory].includes(store.id)
        : false,
  );
  const superStores = activeStores.filter(
    (store) =>
      matchesSuperCategory(store, superCategory) &&
      matchesSearch(store, superQuery, products),
  );
  const selectedHomeCategory = homeCategory && isHomeCategory(homeCategory)
    ? t(`customer.categories.${homeCategory}`)
    : "";

  return (
    <div className="flex flex-col gap-5">
      {tab === "home" && (
        <header className="-mx-4 -mt-5 rounded-b-[28px] bg-[#593B8B] px-4 pb-5 pt-4 text-white shadow-md">
          <div className="flex items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => openProfilePage("addresses")}
              className="flex min-w-0 items-center gap-2 text-left"
            >
              <MapPin className="size-5 shrink-0 text-[#FBB44A]" aria-hidden="true" />
              <span className="min-w-0">
                <span className="block text-[11px] text-white/75">{t("customer.home.deliveryTo")}</span>
                <span className="block max-w-48 truncate text-sm font-semibold">{deliveryAddress}</span>
              </span>
              <ChevronRight className="size-4 shrink-0" aria-hidden="true" />
            </button>
            <div className="flex shrink-0 items-center gap-2">
              <button
                type="button"
                onClick={() => openProfilePage("notifications")}
                aria-label={t("customer.home.notifications")}
                className="relative flex size-10 items-center justify-center rounded-full bg-white/10 hover:bg-white/20"
              >
                <Bell className="size-5" aria-hidden="true" />
                {notificationsEnabled && myOrders.length > 0 && (
                  <span className="absolute right-1 top-1 size-2 rounded-full bg-[#FBB44A]" />
                )}
              </button>
              <button
                type="button"
                onClick={() => setCartOpen(true)}
                aria-label={t("customer.home.openCart")}
                className="relative flex size-10 items-center justify-center rounded-full bg-white/10 hover:bg-white/20"
              >
                <ShoppingCart className="size-5" aria-hidden="true" />
                {cartCount > 0 && (
                  <span className="absolute -right-1 -top-1 flex size-5 items-center justify-center rounded-full bg-[#FBB44A] text-[10px] font-bold text-[#30200A]">
                    {cartCount}
                  </span>
                )}
              </button>
            </div>
          </div>
          <label className="mt-4 flex items-center gap-2 rounded-2xl bg-white px-4 py-3 text-[#593B8B] shadow-sm">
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
        </header>
      )}

      {tab === "home" && (
        activeStore ? (
          <StoreMenu store={activeStore} onBack={() => setActiveStore(null)} />
        ) : homeQuery.trim() || homeCategory ? (
          <section className="flex flex-col gap-3">
            <Button
              type="button"
              variant="ghost"
              onClick={() => {
                setHomeQuery("");
                setHomeCategory(null);
              }}
              className="-ml-2 w-fit gap-1 text-[#593B8B]"
            >
              <ArrowLeft className="size-4" aria-hidden="true" />
              {t("customer.browse.back")}
            </Button>
            <h2 className="text-xl font-bold text-[#593B8B]">
              {homeQuery.trim()
                ? t("customer.browse.searchResults")
                : selectedHomeCategory}
            </h2>
            {renderStoreList(homeStores)}
          </section>
        ) : (
          <>
            <section aria-labelledby="customer-categories-title" className="flex flex-col gap-3">
              <div className="flex items-end justify-between">
                <div>
                  <h2 id="customer-categories-title" className="text-xl font-bold text-[#593B8B]">
                    {t("customer.home.categoriesTitle")}
                  </h2>
                  <p className="text-sm text-muted-foreground">{t("customer.home.categoriesSubtitle")}</p>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                {HOME_CATEGORIES.filter((category) => category.featured).map(({ id, labelKey, Icon }) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => openCategory(id)}
                    className="flex min-h-32 flex-col items-start justify-between rounded-2xl bg-[#F3EFF8] p-4 text-left shadow-sm transition-transform hover:-translate-y-0.5"
                  >
                    <span className="flex size-11 items-center justify-center rounded-full bg-white text-[#593B8B]">
                      <Icon className="size-6" aria-hidden="true" />
                    </span>
                    <span className="text-lg font-bold text-[#593B8B]">{t(labelKey)}</span>
                  </button>
                ))}
              </div>
              <div className="grid grid-cols-2 gap-3">
                {HOME_CATEGORIES.filter((category) => !category.featured).map(({ id, labelKey, Icon }) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => openCategory(id)}
                    className="flex min-h-20 items-center gap-3 rounded-2xl border border-border bg-card p-3 text-left shadow-sm hover:border-[#593B8B]/40"
                  >
                    <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-[#FFF4DE] text-[#593B8B]">
                      <Icon className="size-5" aria-hidden="true" />
                    </span>
                    <span className="font-semibold">{t(labelKey)}</span>
                  </button>
                ))}
              </div>
            </section>
            <button
              type="button"
              onClick={() => chooseTab("promotions")}
              className="flex items-center justify-between gap-3 rounded-2xl bg-[#FBB44A] p-4 text-left text-[#30200A] shadow-sm"
            >
              <span className="flex items-center gap-3">
                <TicketPercent className="size-7 shrink-0" aria-hidden="true" />
                <span className="font-bold">{t("customer.home.promoBanner")}</span>
              </span>
              <ChevronRight className="size-5 shrink-0" aria-hidden="true" />
            </button>
          </>
        )
      )}

      {tab === "super" && (
        activeStore ? (
          <StoreMenu store={activeStore} onBack={() => setActiveStore(null)} />
        ) : (
          <section className="flex flex-col gap-4">
            <div>
              <h2 className="text-2xl font-bold text-[#593B8B]">{t("customer.super.title")}</h2>
              <p className="mt-1 text-sm text-muted-foreground">{t("customer.super.subtitle")}</p>
            </div>
            <label className="flex items-center gap-2 rounded-2xl border border-border bg-card px-4 py-3 text-[#593B8B]">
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
                      ? "bg-[#593B8B] text-white"
                      : "bg-[#F3EFF8] text-[#593B8B]"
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
          <div className="rounded-2xl bg-[#593B8B] p-5 text-white">
            <p className="text-sm text-white/75">{t("customer.promotions.eyebrow")}</p>
            <h2 className="mt-1 text-2xl font-bold">{t("customer.promotions.title")}</h2>
            <p className="mt-2 text-sm text-white/85">{t("customer.promotions.subtitle")}</p>
          </div>
          {renderPromotions()}
        </section>
      )}

      {tab === "orders" && (
        <>
          {justPlaced && (
            <p role="status" className="rounded-xl bg-[#F3EFF8] px-4 py-3 text-sm text-[#593B8B]">
              <Check className="mr-2 inline size-4" aria-hidden="true" />
              {t("customer.orderPlaced")}
            </p>
          )}
          {renderOrders()}
        </>
      )}

      {tab === "profile" && renderProfile()}

      {cartCount > 0 && (
        <div className="fixed inset-x-0 bottom-20 z-30 px-4 pb-[env(safe-area-inset-bottom)]">
          <Button
            type="button"
            onClick={() => setCartOpen(true)}
            className="mx-auto flex h-14 w-full max-w-md items-center justify-between rounded-2xl bg-[#593B8B] px-5 text-white shadow-lg hover:bg-[#4b3075]"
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
        onPlaced={() => {
          setJustPlaced(true);
          setTab("orders");
          setOrderFilter("active");
          setActiveStore(null);
        }}
      />

      <nav
        aria-label={t("customer.navLabel")}
        className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-card pb-[env(safe-area-inset-bottom)]"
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
                    ? "bg-[#593B8B] text-white"
                    : "text-muted-foreground hover:bg-[#F3EFF8]"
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
