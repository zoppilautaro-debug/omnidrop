"use client";

import {
  createContext,
  useCallback,
  useContext,
  useState,
  type ReactNode,
} from "react";

export type Language = "es" | "en";

interface TranslationMap {
  [key: string]: string | TranslationMap;
}

const translations: Record<Language, TranslationMap> = {
  es: {
    app: {
      name: "OmniDrop",
      subtitle: "Quick Commerce hiperlocal con Test-Pi",
    },
    nav: {
      customer: "Cliente",
      merchant: "Comercio",
      rider: "Rider",
    },
    header: {
      connected: "Conectado",
      preview: "Modo demostración",
      balance: "Saldo",
      language: "Idioma",
      currency: "Moneda",
    },
    auth: {
      title: "Autenticación Pi Network",
      message: "Autenticando…",
      failed: "Autenticación fallida",
      retry: "Reintentar autenticación",
      previewButton: "Entrar en Modo Vista Previa (Demo en Navegador)",
      previewHint: "Abierto fuera de Pi Browser — modo demostración sin billetera real",
    },
    customer: {
      tabShop: "Tienda",
      tabOrders: "Mis pedidos",
      storesTitle: "Tiendas cercanas",
      storesSubtitle: "Entregado en minutos. Paga con Test-Pi.",
      ordersTitle: "Tus pedidos",
      noOrders: "Sin pedidos aún",
      noOrdersDesc: "Los pedidos que hagas aparecerán aquí con su estado en vivo.",
      startShopping: "Empezar a comprar",
      cartButton: "Ver carrito",
      checkoutPay: "Pagar",
      checkoutAdd: "Agregar Test-Pi",
      clear: "Limpiar",
      lowBalance: "Tu saldo de Test-Pi es insuficiente para este pedido.",
      orderPlaced: "Pedido realizado. Pasa a Comercio para marcarlo como Listo.",
    },
    merchant: {
      title: "Pedidos entrantes",
      subtitle: "Empaca cada pedido, luego marca Listo para que un repartidor lo recoja.",
      newSection: "Esperando empaquetar",
      noNew: "Sin pedidos nuevos",
      noNewDesc: "Los pedidos de los clientes aparecerán aquí enseguida.",
      handedOff: "Entregados",
      markReady: "Marcar como Listo",
      filter: "Filtrar por tienda",
      allStores: "Todas las tiendas",
    },
    rider: {
      title: "Repartos",
      subtitle: "Reclama un pedido Listo, entrégalo y marca como Entregado.",
      activeSection: "En tu ruta",
      readySection: "Listo para recoger",
      noReady: "Nada que recoger",
      noReadyDesc: "Los pedidos aparecen aquí cuando el comercio los marca como Listo.",
      completedSection: "Completados",
      claim: "Reclamar este pedido",
      deliver: "Marcar como Entregado",
    },
    cart: {
      title: "Tu carrito",
      empty: "Tu carrito está vacío.",
      separateOrders: "Los artículos de {count} tiendas se envían como pedidos separados.",
      review: "Revisa tus artículos y paga con Test-Pi.",
      subtotal: "Subtotal",
      delivery: "Envío",
      total: "Total",
      balance: "Saldo Test-Pi",
      pay: "Pagar",
      addPi: "Agregar {amount} Test-Pi",
    },
    product: {
      add: "Agregar",
      unit: "unidad",
    },
    common: {
      testPi: "Test-Pi",
      local: "equivalente",
      loading: "Cargando tus pedidos…",
      save: "Guardado en tu cuenta Pi",
      saving: "Guardando…",
      offline: "Sin guardar aún - reintentando",
    },
  },
  en: {
    app: {
      name: "OmniDrop",
      subtitle: "Hyperlocal quick commerce with Test-Pi",
    },
    nav: {
      customer: "Customer",
      merchant: "Merchant",
      rider: "Rider",
    },
    header: {
      connected: "Connected",
      preview: "Preview mode",
      balance: "Balance",
      language: "Language",
      currency: "Currency",
    },
    auth: {
      title: "Pi Network Authentication",
      message: "Authenticating…",
       demo: "Entrar en Modo Vista Previa (Demo)",
      failed: "Authentication failed",
      retry: "Retry authentication",
      previewButton: "Enter Preview Mode (Browser Demo)",
      previewHint: "Opened outside Pi Browser — demo mode without real wallet",
    },
    customer: {
      tabShop: "Shop",
      tabOrders: "My orders",
      storesTitle: "Stores near you",
      storesSubtitle: "Delivered in minutes. Pay with Test-Pi.",
      ordersTitle: "Your orders",
      noOrders: "No orders yet",
      noOrdersDesc: "Orders you place will show their live status here.",
      startShopping: "Start shopping",
      cartButton: "View cart",
      checkoutPay: "Pay",
      checkoutAdd: "Add Test-Pi",
      clear: "Clear",
      lowBalance: "Your Test-Pi balance is too low for this order.",
      orderPlaced: "Order placed. Switch to Merchant to mark it Ready.",
    },
    merchant: {
      title: "Incoming orders",
      subtitle: "Pack each order, then mark Ready so a rider can pick it up.",
      newSection: "Waiting to be packed",
      noNew: "No new orders",
      noNewDesc: "Customer orders will appear here right away.",
      handedOff: "Handed off",
      markReady: "Mark as Ready",
      filter: "Filter by store",
      allStores: "All stores",
    },
    rider: {
      title: "Deliveries",
      subtitle: "Claim a ready order, drop it off, then mark Delivered.",
      activeSection: "On your route",
      readySection: "Ready for pickup",
      noReady: "Nothing to pick up",
      noReadyDesc: "Orders show up here as soon as a merchant marks them Ready.",
      completedSection: "Completed",
      claim: "Claim this order",
      deliver: "Mark as Delivered",
    },
    cart: {
      title: "Your cart",
      empty: "Your cart is empty.",
      separateOrders: "Items from {count} stores ship as separate orders.",
      review: "Review your items and pay with Test-Pi.",
      subtotal: "Subtotal",
      delivery: "Delivery",
      total: "Total",
      balance: "Test-Pi balance",
      pay: "Pay",
      addPi: "Add {amount} Test-Pi",
    },
    product: {
      add: "Add",
      unit: "unit",
    },
    common: {
      testPi: "Test-Pi",
      local: "local equivalent",
      loading: "Loading your orders…",
      save: "Saved to your Pi account",
      saving: "Saving…",
      offline: "Not saved yet - retrying",
    },
  },
};

function resolveKey(obj: TranslationMap, key: string): unknown {
  let value: any = obj;
  for (const part of key.split(".")) {
    value = value?.[part];
    if (value === undefined) return undefined;
  }
  return value;
}

interface I18nContextType {
  language: Language;
  setLanguage: (lang: Language) => void;
  t: (key: string) => string;
}

const I18nContext = createContext<I18nContextType | undefined>(undefined);

export function I18nProvider({ children }: { children: ReactNode }) {
  const [language, setLanguage] = useState<Language>("es");

  const t = useCallback(
    (key: string): string => {
      const value = resolveKey(translations[language], key);
      return typeof value === "string" ? value : key;
    },
    [language],
  );

  return (
    <I18nContext.Provider value={{ language, setLanguage, t }}>
      {children}
    </I18nContext.Provider>
  );
}

export function useTranslation() {
  const context = useContext(I18nContext);
  if (context === undefined) {
    throw new Error("useTranslation must be used within an I18nProvider");
  }
  return context;
}
