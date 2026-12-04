/**
 * Markets where OmniDrop π can run its demo. One city is active per demo
 * session (saved in this browser); switching resets the demo orders and
 * reloads, so stores, zones, addresses and map follow the new city.
 *
 * Status is honest: only Mar del Plata is an active pilot. The other markets
 * are under evaluation, pending legal review of Pi payments in each country.
 */

/** Currencies used as local reference for prices (must exist in currency-context). */
export type CityCurrency = "ARS" | "NGN" | "INR" | "SGD" | "KRW" | "EUR" | "GBP";

export type CityId = "mdp" | "los" | "blr" | "sin" | "sel" | "mad" | "bcn" | "lon";

export type CityRegulatoryStatus = "pilot_active" | "under_review";

/** Official ID document types offered at sign-up (onboarding). */
export type DocumentTypeId = "dni" | "nin" | "aadhaar" | "nric" | "rrn" | "passport" | "license";

/** International dialing codes offered next to phone fields. */
export type DialCode = "+54" | "+234" | "+91" | "+65" | "+82" | "+34" | "+44" | "+1";

/** Dialing code selector options (country code shown next to the prefix). */
export const DIAL_CODES: { code: DialCode; country: string }[] = [
  { code: "+54", country: "AR" },
  { code: "+234", country: "NG" },
  { code: "+91", country: "IN" },
  { code: "+65", country: "SG" },
  { code: "+82", country: "KR" },
  { code: "+34", country: "ES" },
  { code: "+44", country: "UK" },
  { code: "+1", country: "US" },
];

export interface CityPoint {
  latitude: number;
  longitude: number;
}

export interface CityConfig {
  id: CityId;
  name: string;
  country: string;
  /** Market label (hub role), without unverified rankings. */
  marketLabel: string;
  center: CityPoint;
  /** Maximum delivery coverage from the center. */
  maxRadiusKm: number;
  /** Four operating zones, in the order of the internal zone ids. */
  zones: [CityZone, CityZone, CityZone, CityZone];
  /** Demo delivery addresses for the customer. */
  demoAddresses: string[];
  currency: CityCurrency;
  /** Demo estimate of local currency per 1 Pi (Pi ≈ 1 USD reference). Not a market price. */
  piRateEstimate: number;
  /** Date and number format for this city. */
  locale: string;
  emergency: {
    /** Main local number shown on the emergency button. */
    primary: string;
    /** What each number is for. */
    detail: string;
  };
  regulatoryStatus: CityRegulatoryStatus;
  /** Phone prefix preselected at sign-up. */
  dialCode: DialCode;
  /** Typical ID document preselected at sign-up. */
  defaultDocType: DocumentTypeId;
}

export interface CityZone {
  name: string;
  /** Approximate center of the neighborhood. */
  center: CityPoint;
}

export const CITY_STORAGE_KEY = "omnidrop_city";
export const DEFAULT_CITY_ID: CityId = "mdp";

export const REGULATORY_LABELS: Record<CityRegulatoryStatus, { es: string; en: string }> = {
  pilot_active: { es: "Piloto activo", en: "Active pilot" },
  under_review: {
    es: "Mercado en evaluación · revisión legal pendiente",
    en: "Market under evaluation · legal review pending",
  },
};

export const CITIES: CityConfig[] = [
  {
    id: "mdp",
    name: "Mar del Plata",
    country: "Argentina",
    marketLabel: "Piloto Fundador",
    center: { latitude: -38.0055, longitude: -57.5426 },
    // The whole real city (Bloque GPS: also the limit to start a rider shift).
    maxRadiusKm: 14,
    zones: [
      { name: "Centro", center: { latitude: -37.9998, longitude: -57.5455 } },
      { name: "Güemes", center: { latitude: -38.0152, longitude: -57.5418 } },
      { name: "Playa Grande", center: { latitude: -38.0256, longitude: -57.5314 } },
      { name: "Constitución", center: { latitude: -37.9622, longitude: -57.5485 } },
    ],
    demoAddresses: ["Güemes, Mar del Plata, Argentina", "Centro, Mar del Plata, Argentina"],
    currency: "ARS",
    piRateEstimate: 1200,
    locale: "es-AR",
    emergency: { primary: "911", detail: "911 policía · 107 emergencias médicas · 100 bomberos" },
    regulatoryStatus: "pilot_active",
    dialCode: "+54",
    defaultDocType: "dni",
  },
  {
    id: "los",
    name: "Lagos",
    country: "Nigeria",
    marketLabel: "Hub África Occidental",
    center: { latitude: 6.4541, longitude: 3.3947 },
    maxRadiusKm: 20,
    zones: [
      { name: "Victoria Island", center: { latitude: 6.4281, longitude: 3.4219 } },
      { name: "Lekki Phase 1", center: { latitude: 6.4474, longitude: 3.4727 } },
      { name: "Ikeja", center: { latitude: 6.6018, longitude: 3.3515 } },
      { name: "Yaba", center: { latitude: 6.5095, longitude: 3.3711 } },
    ],
    demoAddresses: ["Lekki Phase 1, Lagos, Nigeria", "Victoria Island, Lagos, Nigeria"],
    currency: "NGN",
    piRateEstimate: 1550,
    locale: "en-NG",
    emergency: { primary: "112", detail: "112 línea nacional de emergencias · 199 alternativa" },
    regulatoryStatus: "under_review",
    dialCode: "+234",
    defaultDocType: "nin",
  },
  {
    id: "blr",
    name: "Bengaluru",
    country: "India",
    marketLabel: "Hub Asia Sur",
    center: { latitude: 12.9716, longitude: 77.5946 },
    maxRadiusKm: 20,
    zones: [
      { name: "Indiranagar", center: { latitude: 12.9784, longitude: 77.6408 } },
      { name: "Koramangala", center: { latitude: 12.9352, longitude: 77.6245 } },
      { name: "MG Road", center: { latitude: 12.9756, longitude: 77.6066 } },
      { name: "Whitefield", center: { latitude: 12.9698, longitude: 77.75 } },
    ],
    demoAddresses: ["Koramangala, Bengaluru, India", "Indiranagar, Bengaluru, India"],
    currency: "INR",
    piRateEstimate: 84,
    locale: "en-IN",
    emergency: { primary: "112", detail: "112 emergencias (policía, ambulancia y bomberos)" },
    regulatoryStatus: "under_review",
    dialCode: "+91",
    defaultDocType: "aadhaar",
  },
  {
    id: "sin",
    name: "Singapore",
    country: "Singapore",
    marketLabel: "Hub Asia Pacífico · EN/ZH",
    center: { latitude: 1.3521, longitude: 103.8198 },
    maxRadiusKm: 15,
    zones: [
      { name: "Marina Bay", center: { latitude: 1.2834, longitude: 103.8607 } },
      { name: "Orchard", center: { latitude: 1.3048, longitude: 103.8318 } },
      { name: "Bugis", center: { latitude: 1.3008, longitude: 103.8559 } },
      { name: "Jurong East", center: { latitude: 1.3329, longitude: 103.7436 } },
    ],
    demoAddresses: ["Orchard, Singapore", "Marina Bay, Singapore"],
    currency: "SGD",
    piRateEstimate: 1.35,
    locale: "en-SG",
    emergency: { primary: "999", detail: "999 policía · 995 ambulancia y bomberos" },
    regulatoryStatus: "under_review",
    dialCode: "+65",
    defaultDocType: "nric",
  },
  {
    id: "sel",
    name: "Seoul",
    country: "South Korea",
    marketLabel: "Hub Asia Oriental",
    center: { latitude: 37.5665, longitude: 126.978 },
    maxRadiusKm: 16,
    zones: [
      { name: "Gangnam", center: { latitude: 37.4979, longitude: 127.0276 } },
      { name: "Hongdae", center: { latitude: 37.5563, longitude: 126.922 } },
      { name: "Itaewon", center: { latitude: 37.5345, longitude: 126.9946 } },
      { name: "Jamsil", center: { latitude: 37.5133, longitude: 127.1001 } },
    ],
    demoAddresses: ["Hongdae, Seoul, South Korea", "Gangnam, Seoul, South Korea"],
    currency: "KRW",
    piRateEstimate: 1380,
    locale: "ko-KR",
    emergency: { primary: "112", detail: "112 policía · 119 bomberos y ambulancia" },
    regulatoryStatus: "under_review",
    dialCode: "+82",
    defaultDocType: "rrn",
  },
  {
    id: "mad",
    name: "Madrid",
    country: "España",
    marketLabel: "Hub Europa Sur",
    center: { latitude: 40.4168, longitude: -3.7038 },
    maxRadiusKm: 6,
    zones: [
      { name: "Centro", center: { latitude: 40.4168, longitude: -3.7038 } },
      { name: "Salamanca", center: { latitude: 40.43, longitude: -3.68 } },
      { name: "Chamberí", center: { latitude: 40.434, longitude: -3.7036 } },
      { name: "Retiro", center: { latitude: 40.411, longitude: -3.683 } },
    ],
    demoAddresses: ["Salamanca, Madrid, España", "Chamberí, Madrid, España"],
    currency: "EUR",
    piRateEstimate: 0.92,
    locale: "es-ES",
    emergency: { primary: "112", detail: "112 emergencias en toda la UE" },
    regulatoryStatus: "under_review",
    dialCode: "+34",
    defaultDocType: "dni",
  },
  {
    id: "bcn",
    name: "Barcelona",
    country: "España",
    marketLabel: "Hub Europa Sur",
    center: { latitude: 41.3874, longitude: 2.1686 },
    maxRadiusKm: 6,
    zones: [
      { name: "Eixample", center: { latitude: 41.391, longitude: 2.163 } },
      { name: "Gràcia", center: { latitude: 41.4036, longitude: 2.1564 } },
      { name: "Ciutat Vella", center: { latitude: 41.3829, longitude: 2.1774 } },
      { name: "Poblenou", center: { latitude: 41.4036, longitude: 2.203 } },
    ],
    demoAddresses: ["Gràcia, Barcelona, España", "Eixample, Barcelona, España"],
    currency: "EUR",
    piRateEstimate: 0.92,
    locale: "es-ES",
    emergency: { primary: "112", detail: "112 emergencias en toda la UE" },
    regulatoryStatus: "under_review",
    dialCode: "+34",
    defaultDocType: "dni",
  },
  {
    id: "lon",
    name: "London",
    country: "United Kingdom",
    marketLabel: "Hub Europa Norte",
    center: { latitude: 51.5074, longitude: -0.1278 },
    maxRadiusKm: 10,
    zones: [
      { name: "Soho & West End", center: { latitude: 51.5136, longitude: -0.1365 } },
      { name: "Shoreditch", center: { latitude: 51.5265, longitude: -0.0786 } },
      { name: "Canary Wharf", center: { latitude: 51.5054, longitude: -0.0235 } },
      { name: "Kensington", center: { latitude: 51.4991, longitude: -0.1938 } },
    ],
    demoAddresses: ["Shoreditch, London, United Kingdom", "Kensington, London, United Kingdom"],
    currency: "GBP",
    piRateEstimate: 0.79,
    locale: "en-GB",
    emergency: { primary: "999", detail: "999 emergencias · 112 también funciona" },
    regulatoryStatus: "under_review",
    dialCode: "+44",
    defaultDocType: "passport",
  },
];

export function isCityId(value: unknown): value is CityId {
  return CITIES.some((city) => city.id === value);
}

export function getCity(id: CityId): CityConfig {
  return CITIES.find((city) => city.id === id) ?? CITIES[0];
}

/** City saved in this browser; Mar del Plata on the server or by default. */
export function readActiveCityId(): CityId {
  if (typeof window === "undefined") return DEFAULT_CITY_ID;
  try {
    const stored = window.localStorage.getItem(CITY_STORAGE_KEY);
    return isCityId(stored) ? stored : DEFAULT_CITY_ID;
  } catch {
    return DEFAULT_CITY_ID;
  }
}

/**
 * City used when this page loaded. Changing it saves the new city and reloads
 * (see app-header), so module-level demo data is built for one city at a time.
 */
export const ACTIVE_CITY: CityConfig = getCity(readActiveCityId());

/** Saves the city for the next load. Returns false if storage is blocked. */
export function saveActiveCityId(id: CityId): boolean {
  try {
    window.localStorage.setItem(CITY_STORAGE_KEY, id);
    return true;
  } catch {
    return false;
  }
}

/** The pilot city: the demo data (stores, points) is authored around it. */
export const PILOT_CITY: CityConfig = CITIES[0];

/**
 * Moves a point authored in the pilot city to the active city, keeping its
 * offset from the nearest pilot zone (so stores and addresses land in the
 * same kind of neighborhood). Identity in Mar del Plata.
 */
export function moveFromPilot(point: CityPoint, city: CityConfig = ACTIVE_CITY): CityPoint {
  if (city.id === PILOT_CITY.id) return point;
  const nearest = nearestPilotZoneIndex(point);
  const from = PILOT_CITY.zones[nearest].center;
  const to = city.zones[nearest].center;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const lonScale = Math.cos(toRad(from.latitude)) / Math.cos(toRad(to.latitude));
  return {
    latitude: to.latitude + (point.latitude - from.latitude),
    longitude: to.longitude + (point.longitude - from.longitude) * lonScale,
  };
}

/** Index of the pilot zone nearest to a pilot-city point. */
export function nearestPilotZoneIndex(point: CityPoint): number {
  let nearest = 0;
  let best = Number.POSITIVE_INFINITY;
  PILOT_CITY.zones.forEach((zone, index) => {
    const d =
      (zone.center.latitude - point.latitude) ** 2 +
      (zone.center.longitude - point.longitude) ** 2;
    if (d < best) {
      best = d;
      nearest = index;
    }
  });
  return nearest;
}
