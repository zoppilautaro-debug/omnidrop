/**
 * Visual identity per category (rubro) inside the Pi brand: tint background,
 * ink text (contrast >= 5.5:1, see app/globals.css), soft gradient, icon and
 * real photos (Unsplash, each one checked by eye). Presentation only: no
 * business logic. If a photo cannot load (e.g. offline), FoodPhoto shows the
 * brand gradient and the category icon instead.
 */
import {
  Bike,
  Candy,
  Coffee,
  CupSoda,
  Drumstick,
  IceCreamCone,
  Leaf,
  PawPrint,
  Pill,
  Pizza,
  Plug,
  Croissant,
  Sandwich,
  ShoppingBasket,
  Store,
  type LucideIcon,
} from "lucide-react";
import type { StoreIcon } from "@/lib/omnidrop/data";
import { isOwnStoreId } from "@/lib/omnidrop/own-stores";

export type CategoryThemeId =
  | "cafe"
  | "greengrocer"
  | "icecream"
  | "bakery"
  | "drinks"
  | "pharmacy"
  | "pet"
  | "gadget"
  | "errands"
  | "supermarket";

export interface CategoryTheme {
  /** Background tint (cards, thumbnails). */
  tint: string;
  /** Text and icon color on the tint. */
  ink: string;
  /** Soft gradient for banners and category tiles. */
  gradient: string;
  /** Thin accent border. */
  border: string;
  Icon: LucideIcon;
  /** Real photo (Unsplash id, checked by eye); see getPhotoUrl. "": the gradient and the icon. */
  photo: string;
}

export const CATEGORY_THEMES: Record<CategoryThemeId, CategoryTheme> = {
  cafe: {
    tint: "bg-cat-cafe-tint",
    ink: "text-cat-cafe-ink",
    gradient: "bg-linear-to-br from-cat-cafe-tint via-white to-pi-gold-100",
    border: "border-cat-cafe-ink/20",
    Icon: Coffee,
    photo: "1509042239860-f550ce710b93",
  },
  greengrocer: {
    tint: "bg-cat-greengrocer-tint",
    ink: "text-cat-greengrocer-ink",
    gradient: "bg-linear-to-br from-cat-greengrocer-tint via-white to-cat-greengrocer-tint",
    border: "border-cat-greengrocer-ink/20",
    Icon: Leaf,
    photo: "1542838132-92c53300491e",
  },
  icecream: {
    tint: "bg-cat-icecream-tint",
    ink: "text-cat-icecream-ink",
    gradient: "bg-linear-to-br from-cat-icecream-tint via-white to-cat-icecream-pink",
    border: "border-cat-icecream-ink/20",
    Icon: IceCreamCone,
    photo: "1501443762994-82bd5dace89a",
  },
  bakery: {
    tint: "bg-cat-bakery-tint",
    ink: "text-cat-bakery-ink",
    gradient: "bg-linear-to-br from-cat-bakery-tint via-white to-pi-gold-100",
    border: "border-cat-bakery-ink/20",
    Icon: Croissant,
    photo: "1568901346375-23c9450c58cd",
  },
  drinks: {
    tint: "bg-cat-drinks-tint",
    ink: "text-cat-drinks-ink",
    gradient: "bg-linear-to-br from-cat-drinks-tint via-white to-cat-drinks-tint",
    border: "border-cat-drinks-ink/20",
    Icon: CupSoda,
    photo: "1513558161293-cdaf765ed2fd",
  },
  pharmacy: {
    tint: "bg-cat-pharmacy-tint",
    ink: "text-cat-pharmacy-ink",
    gradient: "bg-linear-to-br from-cat-pharmacy-tint via-white to-cat-pharmacy-tint",
    border: "border-cat-pharmacy-ink/20",
    Icon: Pill,
    photo: "1587854692152-cbe660dbde88",
  },
  pet: {
    tint: "bg-cat-pet-tint",
    ink: "text-cat-pet-ink",
    gradient: "bg-linear-to-br from-cat-pet-tint via-white to-cat-pet-tint",
    border: "border-cat-pet-ink/20",
    Icon: PawPrint,
    photo: "1589924691995-400dc9ecc119",
  },
  gadget: {
    tint: "bg-cat-gadget-tint",
    ink: "text-cat-gadget-ink",
    gradient: "bg-linear-to-br from-cat-gadget-tint via-white to-cat-gadget-tint",
    border: "border-cat-gadget-ink/20",
    Icon: Plug,
    photo: "1583394838336-acd977736f90",
  },
  errands: {
    tint: "bg-pi-violet-100",
    ink: "text-pi-violet-700",
    gradient: "bg-linear-to-br from-pi-violet-100 via-white to-pi-gold-100",
    border: "border-pi-gold-400",
    Icon: Bike,
    photo: "1580674285054-bed31e145f59",
  },
  supermarket: {
    // Brand gold tokens (gold-700 on gold-100 >= 4.5:1, see app/globals.css).
    tint: "bg-pi-gold-100",
    ink: "text-pi-gold-700",
    gradient: "bg-linear-to-br from-pi-gold-100 via-white to-cat-greengrocer-tint",
    border: "border-pi-gold-700/20",
    Icon: ShoppingBasket,
    // Bright supermarket aisle, generic signs only (no visible brands).
    photo: "1604719312566-8912e9227c6a",
  },
};

/** Theme of a store from its icon. The kinds without a tile of their own borrow the colors of a near one. */
const STORE_THEMES: Record<StoreIcon, CategoryTheme> = {
  grocery: CATEGORY_THEMES.greengrocer,
  pharmacy: CATEGORY_THEMES.pharmacy,
  bakery: CATEGORY_THEMES.bakery,
  pet: CATEGORY_THEMES.pet,
  gadget: CATEGORY_THEMES.gadget,
  icecream: CATEGORY_THEMES.icecream,
  coffee: CATEGORY_THEMES.cafe,
  market: CATEGORY_THEMES.supermarket,
  pizza: { ...CATEGORY_THEMES.bakery, Icon: Pizza, photo: "1513104890138-7c749659a591" },
  burger: { ...CATEGORY_THEMES.bakery, Icon: Sandwich },
  rotisserie: { ...CATEGORY_THEMES.bakery, Icon: Drumstick, photo: "1598103442097-8b74394b95c6" },
  bread: { ...CATEGORY_THEMES.bakery, photo: "1555507036-ab1f4038808a" },
  kiosk: { ...CATEGORY_THEMES.supermarket, Icon: Candy, photo: "1534723452862-4c874018d66d" },
  other: { ...CATEGORY_THEMES.errands, Icon: Store, photo: "" },
};

export function getStoreTheme(icon: StoreIcon): CategoryTheme {
  return STORE_THEMES[icon];
}

/**
 * Unsplash image URL (free Unsplash License, no attribution required). Sized
 * and cropped on their CDN so phones download small files.
 */
export function getPhotoUrl(photoId: string, width: number, height?: number): string {
  const size = height ? `&h=${height}&fit=crop` : "";
  return `https://images.unsplash.com/photo-${photoId}?w=${width}${size}&q=80&auto=format`;
}

/** Cover photo of each demo store. */
export const STORE_COVER_PHOTO: Record<string, string> = {
  greenleaf: "1542838132-92c53300491e",
  cornerrx: "1631549916768-4119b2e5f926",
  risebake: "1555507036-ab1f4038808a",
  pawsome: "1589924691995-400dc9ecc119",
  sparkgear: "1583394838336-acd977736f90",
  polarscoop: "1501443762994-82bd5dace89a",
};

/** Store cover: its own photo, else its category photo. */
export function getStoreCoverPhoto(storeId: string, icon: StoreIcon): string {
  return STORE_COVER_PHOTO[storeId] ?? getStoreTheme(icon).photo;
}

/**
 * Product photos checked by eye. Products without one use their store cover
 * (still a real photo of the same kind of store).
 */
export const PRODUCT_PHOTO: Record<string, string> = {
  "gl-1": "1603833665858-e61d17a86224",
  "gl-3": "1506976785307-8732e854ad03",
  "gl-4": "1509440159596-0249088772ff",
  "gl-5": "1576045057995-568f588f82fb",
  "rx-1": "1587854692152-cbe660dbde88",
  "rx-2": "1610832958506-aa56368176cf",
  "rb-1": "1555507036-ab1f4038808a",
  "rb-2": "1509042239860-f550ce710b93",
  "rb-4": "1607958996333-41aef7caefaa",
  "rb-5": "1461023058943-07fcbe16d735",
  "pp-1": "1589924691995-400dc9ecc119",
  "pp-2": "1514888286974-6c03e2ca1dba",
  "sg-3": "1583394838336-acd977736f90",
  "ic-1": "1563805042-7684c019e1cb",
  "ic-2": "1488900128323-21503983a07e",
  "ic-3": "1497034825429-c343d7c6a68f",
  "ic-4": "1501443762994-82bd5dace89a",
};

/** A real product of an own store never gets a photo of something else: without one, its icon. */
export function getProductPhoto(productId: string, storeId: string, icon: StoreIcon): string {
  return PRODUCT_PHOTO[productId] ?? (isOwnStoreId(storeId) ? "" : getStoreCoverPhoto(storeId, icon));
}

/** Photos for the Customer promo carousel (each one checked by eye). */
export const PROMO_PHOTOS = {
  /** Merienda suggestion: coffee and croissant at the bakery. */
  merienda: "1495474472287-4d71bcdd2085",
  /** $OMNI bonus card: ice cream sundae. */
  omniBonus: "1563805042-7684c019e1cb",
  /** Artisan ice cream (Heladería). */
  iceCream: "1501443762994-82bd5dace89a",
  /** Burger (Panadería y comidas). */
  burger: "1568901346375-23c9450c58cd",
} as const;

/** Carousel photo of each preloaded demo promotion (DEMO_PROMOTIONS in data.ts). */
export const DEMO_PROMOTION_PHOTO: Record<string, string> = {
  "demo-promo-merienda": PROMO_PHOTOS.merienda,
  "demo-promo-gelato": PROMO_PHOTOS.iceCream,
};

