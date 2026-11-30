/**
 * Visual identity per category (rubro) inside the Pi brand: tint background,
 * ink text (contrast >= 5.5:1, see app/globals.css), soft gradient, icon and
 * emoji thumbnails for products. Presentation only: no business logic.
 */
import {
  Bike,
  Coffee,
  CupSoda,
  IceCreamCone,
  Leaf,
  PawPrint,
  Pill,
  Plug,
  Croissant,
  type LucideIcon,
} from "lucide-react";
import type { StoreIcon } from "@/lib/omnidrop/data";

export type CategoryThemeId =
  | "cafe"
  | "greengrocer"
  | "icecream"
  | "bakery"
  | "drinks"
  | "pharmacy"
  | "pet"
  | "gadget"
  | "errands";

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
  emoji: string;
}

export const CATEGORY_THEMES: Record<CategoryThemeId, CategoryTheme> = {
  cafe: {
    tint: "bg-cat-cafe-tint",
    ink: "text-cat-cafe-ink",
    gradient: "bg-linear-to-br from-cat-cafe-tint via-white to-pi-gold-100",
    border: "border-cat-cafe-ink/20",
    Icon: Coffee,
    emoji: "☕",
  },
  greengrocer: {
    tint: "bg-cat-greengrocer-tint",
    ink: "text-cat-greengrocer-ink",
    gradient: "bg-linear-to-br from-cat-greengrocer-tint via-white to-cat-greengrocer-tint",
    border: "border-cat-greengrocer-ink/20",
    Icon: Leaf,
    emoji: "🥬",
  },
  icecream: {
    tint: "bg-cat-icecream-tint",
    ink: "text-cat-icecream-ink",
    gradient: "bg-linear-to-br from-cat-icecream-tint via-white to-cat-icecream-pink",
    border: "border-cat-icecream-ink/20",
    Icon: IceCreamCone,
    emoji: "🍦",
  },
  bakery: {
    tint: "bg-cat-bakery-tint",
    ink: "text-cat-bakery-ink",
    gradient: "bg-linear-to-br from-cat-bakery-tint via-white to-pi-gold-100",
    border: "border-cat-bakery-ink/20",
    Icon: Croissant,
    emoji: "🥐",
  },
  drinks: {
    tint: "bg-cat-drinks-tint",
    ink: "text-cat-drinks-ink",
    gradient: "bg-linear-to-br from-cat-drinks-tint via-white to-cat-drinks-tint",
    border: "border-cat-drinks-ink/20",
    Icon: CupSoda,
    emoji: "🥤",
  },
  pharmacy: {
    tint: "bg-cat-pharmacy-tint",
    ink: "text-cat-pharmacy-ink",
    gradient: "bg-linear-to-br from-cat-pharmacy-tint via-white to-cat-pharmacy-tint",
    border: "border-cat-pharmacy-ink/20",
    Icon: Pill,
    emoji: "💊",
  },
  pet: {
    tint: "bg-cat-pet-tint",
    ink: "text-cat-pet-ink",
    gradient: "bg-linear-to-br from-cat-pet-tint via-white to-cat-pet-tint",
    border: "border-cat-pet-ink/20",
    Icon: PawPrint,
    emoji: "🐾",
  },
  gadget: {
    tint: "bg-cat-gadget-tint",
    ink: "text-cat-gadget-ink",
    gradient: "bg-linear-to-br from-cat-gadget-tint via-white to-cat-gadget-tint",
    border: "border-cat-gadget-ink/20",
    Icon: Plug,
    emoji: "🔌",
  },
  errands: {
    tint: "bg-pi-violet-100",
    ink: "text-pi-violet-700",
    gradient: "bg-linear-to-br from-pi-violet-100 via-white to-pi-gold-100",
    border: "border-pi-gold-400",
    Icon: Bike,
    emoji: "📦",
  },
};

/** Theme of a store from its icon. */
export const STORE_ICON_THEME: Record<StoreIcon, CategoryThemeId> = {
  grocery: "greengrocer",
  pharmacy: "pharmacy",
  bakery: "bakery",
  pet: "pet",
  gadget: "gadget",
  icecream: "icecream",
};

export function getStoreTheme(icon: StoreIcon): CategoryTheme {
  return CATEGORY_THEMES[STORE_ICON_THEME[icon]];
}

/** Illustrated thumbnail per demo product (emoji on the category tint). */
export const PRODUCT_EMOJI: Record<string, string> = {
  "gl-1": "🍌",
  "gl-2": "🥛",
  "gl-3": "🥚",
  "gl-4": "🍞",
  "gl-5": "🥬",
  "rx-1": "💊",
  "rx-2": "🍊",
  "rx-3": "🩹",
  "rx-4": "🧴",
  "rx-5": "🍯",
  "rb-1": "🥐",
  "rb-2": "☕",
  "rb-3": "🌀",
  "rb-4": "🧁",
  "rb-5": "🧊",
  "pp-1": "🦴",
  "pp-2": "🐟",
  "pp-3": "🧶",
  "pp-4": "🐈",
  "sg-1": "🔌",
  "sg-2": "⚡",
  "sg-3": "🎧",
  "sg-4": "🔋",
  "ic-1": "🍨",
  "ic-2": "🍓",
  "ic-3": "🍦",
  "ic-4": "🧊",
  "ic-5": "☕",
};

/** Emoji for a product: its own, else the store category emoji. */
export function getProductEmoji(productId: string, storeIcon: StoreIcon): string {
  return PRODUCT_EMOJI[productId] ?? getStoreTheme(storeIcon).emoji;
}
