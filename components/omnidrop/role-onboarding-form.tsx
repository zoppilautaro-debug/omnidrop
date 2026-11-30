"use client";

/**
 * Onboarding for Merchant (store sign-up request) and Rider (two-step sign-up
 * with documents by vehicle and a road-safety operating agreement).
 *
 * DEMO ONLY: applications live in this browser's localStorage
 * (STORAGE_KEY). Nothing is verified against real documents, the "digital
 * signature" is a typed name plus a timestamp (not a legally valid electronic
 * signature) and approving a store in /admin does not create an operating
 * store: the demo stores are fixed in lib/omnidrop/data.ts. A real sign-up
 * needs a backend, document checks and a contract reviewed by a lawyer.
 */
import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from "react";
import { ArrowLeft, Bike, Car, CheckCircle2, FileSignature, ShieldCheck, Store } from "lucide-react";
import { Button } from "@/components/ui/button";
import { usePlatformConfig } from "@/contexts/platform-config-context";
import { useRiderOperations, type RiderVehicle } from "@/contexts/rider-operations-context";
import { useTranslation } from "@/lib/i18n";
import { ACTIVE_CITY } from "@/lib/omnidrop/cities";
import type { StoreCategoryId } from "@/lib/omnidrop/data";

const STORAGE_KEY = "omnidrop_onboarding_applications";
/** Same-tab sync between components (storage events only reach other tabs). */
const CHANGE_EVENT = "omnidrop-onboarding-change";
/** Version of the demo operating agreement text shown in step 2. */
export const RIDER_CONTRACT_VERSION = "demo-2026-11";
/** Demo usernames that already exist; a sign-up cannot take them. */
const RESERVED_USERNAMES = ["dueno", "mostrador", "rider", "admin", "soporte"];

export type OnboardingStatus = "pending" | "approved" | "rejected";

export interface MerchantApplication {
  id: string;
  storeName: string;
  category: StoreCategoryId;
  address: string;
  city: string;
  ownerName: string;
  piUsername: string;
  contact: string;
  /** Platform commission shown when the terms were accepted. */
  commissionPercent: number;
  termsAcceptedAt: number;
  submittedAt: number;
  status: OnboardingStatus;
  reviewedAt: number | null;
  reviewedBy: string | null;
}

export interface RiderApplication {
  id: string;
  /** Rider id used in the operating context (rider profile). */
  riderId: string;
  fullName: string;
  piUsername: string;
  vehicle: RiderVehicle;
  /** Only the last characters are kept (privacy); never the full number. */
  documentMasked: string;
  /** Declared for motorcycle and car; not required for bike. */
  licenseConfirmed: boolean;
  insurancePolicyNumber: string;
  emergencyContactName: string;
  emergencyContactPhone: string;
  contractVersion: string;
  safetyAcceptedAt: number;
  signatureName: string;
  signedAt: number;
  submittedAt: number;
  status: OnboardingStatus;
  reviewedAt: number | null;
  reviewedBy: string | null;
}

interface OnboardingState {
  merchants: MerchantApplication[];
  riders: RiderApplication[];
}

const EMPTY_STATE: OnboardingState = { merchants: [], riders: [] };

const STORE_CATEGORIES: StoreCategoryId[] = [
  "supermarket",
  "greengrocer",
  "bakery",
  "coffee",
  "iceCream",
  "drinks",
  "pharmacy",
];
const VEHICLES: RiderVehicle[] = ["bike", "motorcycle", "car"];
const STATUSES: OnboardingStatus[] = ["pending", "approved", "rejected"];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isText(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0 && value.length <= 120;
}

function isTime(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function isReview(record: Record<string, unknown>): boolean {
  return (
    STATUSES.includes(record.status as OnboardingStatus) &&
    (record.reviewedAt === null || isTime(record.reviewedAt)) &&
    (record.reviewedBy === null || isText(record.reviewedBy))
  );
}

/** Reads saved applications; invalid entries are skipped, not trusted. */
function parseState(serialized: string): OnboardingState {
  const parsed: unknown = JSON.parse(serialized);
  if (!isRecord(parsed)) return EMPTY_STATE;
  const merchants = (Array.isArray(parsed.merchants) ? parsed.merchants : []).filter(
    (item): item is MerchantApplication =>
      isRecord(item) &&
      isText(item.id) &&
      isText(item.storeName) &&
      STORE_CATEGORIES.includes(item.category as StoreCategoryId) &&
      isText(item.address) &&
      isText(item.city) &&
      isText(item.ownerName) &&
      isText(item.piUsername) &&
      isText(item.contact) &&
      typeof item.commissionPercent === "number" &&
      isTime(item.termsAcceptedAt) &&
      isTime(item.submittedAt) &&
      isReview(item),
  );
  const riders = (Array.isArray(parsed.riders) ? parsed.riders : []).filter(
    (item): item is RiderApplication =>
      isRecord(item) &&
      isText(item.id) &&
      isText(item.riderId) &&
      isText(item.fullName) &&
      isText(item.piUsername) &&
      VEHICLES.includes(item.vehicle as RiderVehicle) &&
      isText(item.documentMasked) &&
      typeof item.licenseConfirmed === "boolean" &&
      typeof item.insurancePolicyNumber === "string" &&
      isText(item.emergencyContactName) &&
      isText(item.emergencyContactPhone) &&
      isText(item.contractVersion) &&
      isTime(item.safetyAcceptedAt) &&
      isText(item.signatureName) &&
      isTime(item.signedAt) &&
      isTime(item.submittedAt) &&
      isReview(item),
  );
  return { merchants, riders };
}

function loadState(): OnboardingState {
  const serialized = window.localStorage.getItem(STORAGE_KEY);
  return serialized === null ? EMPTY_STATE : parseState(serialized);
}

export function normalizeUsername(value: string): string {
  return value.trim().replace(/^@/, "").toLowerCase();
}

function newId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

/** Keeps only the last 3 characters of an ID number. */
function maskDocument(value: string): string {
  const clean = value.replace(/\s+/g, "");
  return `•••${clean.slice(-3)}`;
}

/** Shared store of onboarding applications (Merchant and Rider). */
export function useOnboardingApplications() {
  const [state, setState] = useState<OnboardingState>(EMPTY_STATE);
  const [ready, setReady] = useState(false);
  const [storageError, setStorageError] = useState(false);

  useEffect(() => {
    function sync() {
      try {
        setState(loadState());
        setStorageError(false);
      } catch (error) {
        console.error("Could not load onboarding applications:", error);
        setStorageError(true);
      }
    }
    function onStorage(event: StorageEvent) {
      if (event.key === STORAGE_KEY || event.key === null) sync();
    }
    sync();
    setReady(true);
    window.addEventListener("storage", onStorage);
    window.addEventListener(CHANGE_EVENT, sync);
    return () => {
      window.removeEventListener("storage", onStorage);
      window.removeEventListener(CHANGE_EVENT, sync);
    };
  }, []);

  const update = useCallback((change: (current: OnboardingState) => OnboardingState) => {
    try {
      const next = change(loadState());
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      setState(next);
      setStorageError(false);
      window.dispatchEvent(new Event(CHANGE_EVENT));
      return true;
    } catch (error) {
      console.error("Could not save onboarding applications:", error);
      setStorageError(true);
      return false;
    }
  }, []);

  /** True when the username already has a pending or approved application. */
  const isUsernameTaken = useCallback(
    (username: string) => {
      const name = normalizeUsername(username);
      if (RESERVED_USERNAMES.includes(name)) return true;
      return [...state.merchants, ...state.riders].some(
        (application) =>
          normalizeUsername(application.piUsername) === name && application.status !== "rejected",
      );
    },
    [state],
  );

  const submitMerchant = useCallback(
    (
      input: Omit<MerchantApplication, "id" | "submittedAt" | "status" | "reviewedAt" | "reviewedBy">,
    ) =>
      update((current) => ({
        ...current,
        merchants: [
          {
            ...input,
            id: newId("merchant-app"),
            submittedAt: Date.now(),
            status: "pending" as const,
            reviewedAt: null,
            reviewedBy: null,
          },
          ...current.merchants,
        ].slice(0, 50),
      })),
    [update],
  );

  const submitRider = useCallback(
    (
      input: Omit<RiderApplication, "id" | "submittedAt" | "status" | "reviewedAt" | "reviewedBy">,
    ) =>
      update((current) => ({
        ...current,
        riders: [
          {
            ...input,
            id: newId("rider-app"),
            submittedAt: Date.now(),
            status: "pending" as const,
            reviewedAt: null,
            reviewedBy: null,
          },
          ...current.riders,
        ].slice(0, 50),
      })),
    [update],
  );

  /** Admin review (Owner or Lead Moderator): approve or reject a request. */
  const reviewApplication = useCallback(
    (kind: "merchant" | "rider", id: string, status: Exclude<OnboardingStatus, "pending">, reviewer: string) =>
      update((current) => {
        const review = { status, reviewedAt: Date.now(), reviewedBy: reviewer };
        return kind === "merchant"
          ? {
              ...current,
              merchants: current.merchants.map((item) => (item.id === id ? { ...item, ...review } : item)),
            }
          : {
              ...current,
              riders: current.riders.map((item) => (item.id === id ? { ...item, ...review } : item)),
            };
      }),
    [update],
  );

  return {
    ready,
    storageError,
    merchantApplications: state.merchants,
    riderApplications: state.riders,
    isUsernameTaken,
    submitMerchant,
    submitRider,
    reviewApplication,
  };
}

/* ------------------------------------------------------------------ */
/* Copy (es / en; other languages fall back to English, like the rest  */
/* of the Customer carousel texts).                                    */
/* ------------------------------------------------------------------ */

const COPY = {
  es: {
    demoNotice:
      "Demo local: los datos se guardan solo en este navegador y nadie los verifica. No cargues documentos ni datos reales.",
    required: "Completá todos los campos obligatorios.",
    usernameInvalid: "El usuario Pi debe tener entre 3 y 30 letras, números o guiones bajos.",
    usernameTaken: "Ese usuario ya tiene una solicitud o es una cuenta demo.",
    saveError: "No se pudo guardar la solicitud en este navegador.",
    piUsername: "Usuario Pi",
    // Merchant
    merchantTitle: "Registrar mi comercio",
    storeName: "Nombre del local",
    category: "Categoría principal",
    address: "Dirección",
    cityHint: "Ciudad activa",
    ownerName: "Nombre del titular",
    contact: "Contacto (teléfono o email)",
    commissionTerms:
      "Acepto la comisión de la plataforma de {percent}% por pedido entregado (valor configurable por Admin) y las condiciones de servicio.",
    sendMerchant: "Enviar solicitud",
    merchantSent: "Solicitud enviada",
    merchantSentBody:
      "Tu local quedó pendiente de verificación en /admin. Mientras tanto podés entrar en modo evaluación: vas a recorrer el panel con los locales de demostración; aprobarlo en la demo no crea un local operativo.",
    // Rider
    riderTitle: "Alta de repartidor",
    step: "Paso {current} de 2",
    step1: "Identidad y vehículo",
    step2: "Contrato operativo y seguridad vial",
    fullName: "Nombre completo",
    vehicle: "Vehículo",
    vehicles: { bike: "Bicicleta", motorcycle: "Moto", car: "Auto" },
    document: "Número de documento / ID",
    documentHint: "Solo se guardan los últimos 3 caracteres.",
    licenseConfirm: "Confirmo que tengo licencia de conducir vigente para este vehículo.",
    insurance: "Póliza de seguro de responsabilidad civil",
    emergencyName: "Contacto de emergencia (nombre)",
    emergencyPhone: "Teléfono de emergencia",
    next: "Continuar",
    back: "Volver",
    contractIntro: "Resumen de condiciones (texto de demostración, no es un contrato legal):",
    contractTerms: [
      "Relación independiente: prestás el servicio de forma autónoma, eligiendo cuándo conectarte. No hay relación de dependencia con OmniDrop.",
      "Seguridad vial: uso obligatorio de casco y elementos de seguridad (luces, chaleco reflectivo) en cada entrega, y respeto de las normas de tránsito.",
      "Custodia del pedido: sos responsable del pedido desde el retiro (PIN/QR del comercio) hasta la entrega (PIN/QR del cliente).",
      "Revisiones: OmniDrop puede revisar entregas, incidencias y documentación; un incumplimiento puede pausar la cuenta y siempre podés apelar.",
    ],
    acceptContract: "Leí y acepto las condiciones operativas y de seguridad vial.",
    signature: "Firma digital: escribí tu nombre completo",
    signatureHint: "Debe coincidir con el nombre del paso 1. Se guarda con fecha y hora.",
    signatureMismatch: "La firma debe coincidir con tu nombre completo.",
    sendRider: "Firmar y enviar",
    riderSent: "Alta enviada",
    riderSentBody:
      "Tu documentación declarada y tu firma quedaron registradas y visibles en la ficha del repartidor en /admin, pendientes de verificación. Podés entrar en modo evaluación con el perfil Rider de demostración.",
    enterEvaluation: "Entrar en modo evaluación",
    vehicleRequirements: "Moto y Auto requieren licencia vigente y seguro de responsabilidad civil.",
  },
  en: {
    demoNotice:
      "Local demo: data is stored only in this browser and nobody verifies it. Do not enter real documents or personal data.",
    required: "Fill in all required fields.",
    usernameInvalid: "The Pi username must have 3 to 30 letters, numbers or underscores.",
    usernameTaken: "That username already has a request or is a demo account.",
    saveError: "The request could not be saved in this browser.",
    piUsername: "Pi username",
    merchantTitle: "Register my store",
    storeName: "Store name",
    category: "Main category",
    address: "Address",
    cityHint: "Active city",
    ownerName: "Owner name",
    contact: "Contact (phone or email)",
    commissionTerms:
      "I accept the platform commission of {percent}% per delivered order (set by Admin) and the service terms.",
    sendMerchant: "Send request",
    merchantSent: "Request sent",
    merchantSentBody:
      "Your store is pending verification in /admin. Meanwhile you can enter evaluation mode and explore the panel with the demo stores; approving it in the demo does not create an operating store.",
    riderTitle: "Rider sign-up",
    step: "Step {current} of 2",
    step1: "Identity and vehicle",
    step2: "Operating agreement and road safety",
    fullName: "Full name",
    vehicle: "Vehicle",
    vehicles: { bike: "Bicycle", motorcycle: "Motorcycle", car: "Car" },
    document: "ID / document number",
    documentHint: "Only the last 3 characters are kept.",
    licenseConfirm: "I confirm I hold a valid driving licence for this vehicle.",
    insurance: "Third-party liability insurance policy",
    emergencyName: "Emergency contact (name)",
    emergencyPhone: "Emergency phone",
    next: "Continue",
    back: "Back",
    contractIntro: "Summary of terms (demo text, not a legal contract):",
    contractTerms: [
      "Independent relationship: you provide the service on your own, choosing when to connect. There is no employment relationship with OmniDrop.",
      "Road safety: a helmet and safety gear (lights, reflective vest) are mandatory on every delivery, and traffic rules must be respected.",
      "Order custody: you are responsible for the order from pickup (store PIN/QR) to delivery (customer PIN/QR).",
      "Reviews: OmniDrop may review deliveries, incidents and documents; a breach can pause the account and you can always appeal.",
    ],
    acceptContract: "I have read and accept the operating and road-safety terms.",
    signature: "Digital signature: type your full name",
    signatureHint: "It must match the name in step 1. It is saved with date and time.",
    signatureMismatch: "The signature must match your full name.",
    sendRider: "Sign and send",
    riderSent: "Sign-up sent",
    riderSentBody:
      "Your declared documents and signature are recorded and visible in the rider file in /admin, pending verification. You can enter evaluation mode with the demo Rider profile.",
    enterEvaluation: "Enter evaluation mode",
    vehicleRequirements: "Motorcycle and Car require a valid licence and liability insurance.",
  },
};

type Copy = (typeof COPY)["es"];

const INPUT_CLASS = "rounded-lg border border-border bg-background px-3 py-2.5 text-sm font-normal";

function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="flex flex-col gap-1.5 text-sm font-medium">
      {label}
      {children}
      {hint && <span className="text-xs font-normal text-muted-foreground">{hint}</span>}
    </label>
  );
}

function DemoNotice({ copy }: { copy: Copy }) {
  return (
    <p className="rounded-xl border border-pi-gold-400/60 bg-pi-gold-100 p-3 text-xs text-pi-gold-700">
      {copy.demoNotice}
    </p>
  );
}

function SentScreen({
  title,
  body,
  copy,
  onEnterEvaluation,
}: {
  title: string;
  body: string;
  copy: Copy;
  onEnterEvaluation: () => void;
}) {
  return (
    <div role="status" className="flex flex-col items-center gap-3 py-2 text-center">
      <CheckCircle2 className="size-10 text-pi-violet-700" aria-hidden="true" />
      <h2 className="text-lg font-bold">{title}</h2>
      <p className="text-sm text-muted-foreground">{body}</p>
      <Button type="button" className="w-full" onClick={onEnterEvaluation}>
        {copy.enterEvaluation}
      </Button>
    </div>
  );
}

function MerchantOnboardingForm({
  copy,
  onEnterEvaluation,
}: {
  copy: Copy;
  onEnterEvaluation: (username: string) => void;
}) {
  const { t } = useTranslation();
  const { config } = usePlatformConfig();
  const { ready, isUsernameTaken, submitMerchant } = useOnboardingApplications();
  const [storeName, setStoreName] = useState("");
  const [category, setCategory] = useState<StoreCategoryId>("bakery");
  const [address, setAddress] = useState("");
  const [ownerName, setOwnerName] = useState("");
  const [piUsername, setPiUsername] = useState("");
  const [contact, setContact] = useState("");
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sentUsername, setSentUsername] = useState<string | null>(null);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const username = normalizeUsername(piUsername);
    if (
      [storeName, address, ownerName, contact].some((value) => value.trim().length < 2) ||
      !acceptedTerms
    ) {
      setError(copy.required);
      return;
    }
    if (!/^[a-z0-9_]{3,30}$/.test(username)) {
      setError(copy.usernameInvalid);
      return;
    }
    if (isUsernameTaken(username)) {
      setError(copy.usernameTaken);
      return;
    }
    const saved = submitMerchant({
      storeName: storeName.trim().slice(0, 80),
      category,
      address: address.trim().slice(0, 120),
      city: ACTIVE_CITY.name,
      ownerName: ownerName.trim().slice(0, 80),
      piUsername: `@${username}`,
      contact: contact.trim().slice(0, 80),
      commissionPercent: config.platformCommissionPercent,
      termsAcceptedAt: Date.now(),
    });
    if (!saved) {
      setError(copy.saveError);
      return;
    }
    setSentUsername(`@${username}`);
  }

  if (sentUsername) {
    return (
      <SentScreen
        title={copy.merchantSent}
        body={copy.merchantSentBody}
        copy={copy}
        onEnterEvaluation={() => onEnterEvaluation(sentUsername)}
      />
    );
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
      <h2 className="flex items-center gap-2 text-base font-bold">
        <Store className="size-4 text-pi-violet-700" aria-hidden="true" />
        {copy.merchantTitle}
      </h2>
      <DemoNotice copy={copy} />
      <Field label={copy.storeName}>
        <input className={INPUT_CLASS} maxLength={80} value={storeName} onChange={(event) => setStoreName(event.target.value)} required />
      </Field>
      <Field label={copy.category}>
        <select
          className={INPUT_CLASS}
          value={category}
          onChange={(event) => setCategory(event.target.value as StoreCategoryId)}
        >
          {STORE_CATEGORIES.map((id) => (
            <option key={id} value={id}>
              {t(`customer.categories.${id}`)}
            </option>
          ))}
        </select>
      </Field>
      <Field label={copy.address} hint={`${copy.cityHint}: ${ACTIVE_CITY.name}, ${ACTIVE_CITY.country}`}>
        <input className={INPUT_CLASS} maxLength={120} value={address} onChange={(event) => setAddress(event.target.value)} autoComplete="street-address" required />
      </Field>
      <Field label={copy.ownerName}>
        <input className={INPUT_CLASS} maxLength={80} value={ownerName} onChange={(event) => setOwnerName(event.target.value)} autoComplete="name" required />
      </Field>
      <Field label={copy.piUsername}>
        <input className={INPUT_CLASS} maxLength={31} value={piUsername} onChange={(event) => setPiUsername(event.target.value)} placeholder="@usuario" autoComplete="username" required />
      </Field>
      <Field label={copy.contact}>
        <input className={INPUT_CLASS} maxLength={80} value={contact} onChange={(event) => setContact(event.target.value)} required />
      </Field>
      <label className="flex items-start gap-2 text-sm">
        <input
          type="checkbox"
          className="mt-1 size-4 accent-pi-violet-700"
          checked={acceptedTerms}
          onChange={(event) => setAcceptedTerms(event.target.checked)}
        />
        <span>{copy.commissionTerms.replace("{percent}", String(config.platformCommissionPercent))}</span>
      </label>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <Button type="submit" className="w-full" disabled={!ready}>
        {copy.sendMerchant}
      </Button>
    </form>
  );
}

function RiderOnboardingForm({
  copy,
  onEnterEvaluation,
}: {
  copy: Copy;
  onEnterEvaluation: (username: string) => void;
}) {
  const { updateRiderProfile, signIndependentAgreement } = useRiderOperations();
  const { ready, isUsernameTaken, submitRider } = useOnboardingApplications();
  const [step, setStep] = useState<1 | 2>(1);
  const [fullName, setFullName] = useState("");
  const [piUsername, setPiUsername] = useState("");
  const [vehicle, setVehicle] = useState<RiderVehicle>("bike");
  const [documentNumber, setDocumentNumber] = useState("");
  const [licenseConfirmed, setLicenseConfirmed] = useState(false);
  const [insurance, setInsurance] = useState("");
  const [emergencyName, setEmergencyName] = useState("");
  const [emergencyPhone, setEmergencyPhone] = useState("");
  const [acceptedContract, setAcceptedContract] = useState(false);
  const [signature, setSignature] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [sentUsername, setSentUsername] = useState<string | null>(null);
  const motorized = vehicle !== "bike";

  function validateStep1(): string | null {
    const username = normalizeUsername(piUsername);
    if (
      fullName.trim().length < 3 ||
      emergencyName.trim().length < 2 ||
      !/^[+\d][\d\s-]{5,19}$/.test(emergencyPhone.trim()) ||
      !/^[A-Za-z0-9.\s-]{6,20}$/.test(documentNumber.trim()) ||
      (motorized && (!licenseConfirmed || insurance.trim().length < 4))
    ) {
      return copy.required;
    }
    if (!/^[a-z0-9_]{3,30}$/.test(username)) return copy.usernameInvalid;
    if (isUsernameTaken(username)) return copy.usernameTaken;
    return null;
  }

  function goToStep2(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const problem = validateStep1();
    setError(problem);
    if (!problem) setStep(2);
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const problem = validateStep1();
    if (problem) {
      setError(problem);
      setStep(1);
      return;
    }
    if (!acceptedContract) {
      setError(copy.required);
      return;
    }
    const sameName = (value: string) => value.trim().replace(/\s+/g, " ").toLocaleLowerCase();
    if (sameName(signature) !== sameName(fullName)) {
      setError(copy.signatureMismatch);
      return;
    }
    const username = normalizeUsername(piUsername);
    const riderId = `rider-${username}`;
    const now = Date.now();
    const policy = motorized ? insurance.trim().slice(0, 60) : "";
    const saved = submitRider({
      riderId,
      fullName: fullName.trim().slice(0, 80),
      piUsername: `@${username}`,
      vehicle,
      documentMasked: maskDocument(documentNumber),
      licenseConfirmed: motorized && licenseConfirmed,
      insurancePolicyNumber: policy,
      emergencyContactName: emergencyName.trim().slice(0, 80),
      emergencyContactPhone: emergencyPhone.trim().slice(0, 20),
      contractVersion: RIDER_CONTRACT_VERSION,
      safetyAcceptedAt: now,
      signatureName: signature.trim().slice(0, 80),
      signedAt: now,
    });
    if (!saved) {
      setError(copy.saveError);
      return;
    }
    // Operating context (existing API): vehicle and policy on the rider
    // profile; the independent agreement is signed there when a policy exists
    // (that function requires one). Bike riders keep the signature in the
    // application record above.
    updateRiderProfile(riderId, { vehicle, insurancePolicyNumber: policy });
    if (policy) signIndependentAgreement(riderId);
    setSentUsername(`@${username}`);
  }

  if (sentUsername) {
    return (
      <SentScreen
        title={copy.riderSent}
        body={copy.riderSentBody}
        copy={copy}
        onEnterEvaluation={() => onEnterEvaluation(sentUsername)}
      />
    );
  }

  const stepLabel = copy.step.replace("{current}", String(step));

  return (
    <div className="flex flex-col gap-4">
      <div>
        <h2 className="flex items-center gap-2 text-base font-bold">
          <FileSignature className="size-4 text-pi-violet-700" aria-hidden="true" />
          {copy.riderTitle}
        </h2>
        <p className="mt-1 text-xs font-semibold uppercase tracking-wide text-pi-violet-700">
          {stepLabel} · {step === 1 ? copy.step1 : copy.step2}
        </p>
        <div className="mt-2 grid grid-cols-2 gap-1" aria-hidden="true">
          <span className="h-1.5 rounded-full bg-pi-violet-700" />
          <span className={`h-1.5 rounded-full ${step === 2 ? "bg-pi-violet-700" : "bg-pi-violet-100"}`} />
        </div>
      </div>
      <DemoNotice copy={copy} />

      {step === 1 ? (
        <form onSubmit={goToStep2} className="flex flex-col gap-4" noValidate>
          <Field label={copy.fullName}>
            <input className={INPUT_CLASS} maxLength={80} value={fullName} onChange={(event) => setFullName(event.target.value)} autoComplete="name" required />
          </Field>
          <Field label={copy.piUsername}>
            <input className={INPUT_CLASS} maxLength={31} value={piUsername} onChange={(event) => setPiUsername(event.target.value)} placeholder="@usuario" autoComplete="username" required />
          </Field>
          <fieldset className="flex flex-col gap-1.5">
            <legend className="mb-1.5 text-sm font-medium">{copy.vehicle}</legend>
            <div className="grid grid-cols-3 gap-2">
              {VEHICLES.map((option) => {
                const Icon = option === "car" ? Car : Bike;
                const selected = vehicle === option;
                return (
                  <button
                    key={option}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => setVehicle(option)}
                    className={`flex min-h-12 flex-col items-center justify-center gap-1 rounded-xl border text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pi-violet-700 ${
                      selected
                        ? "border-pi-violet-700 bg-pi-violet-700 text-white"
                        : "border-border bg-background hover:bg-pi-violet-50"
                    }`}
                  >
                    <Icon className="size-4" aria-hidden="true" />
                    {copy.vehicles[option]}
                  </button>
                );
              })}
            </div>
            <span className="text-xs text-muted-foreground">{copy.vehicleRequirements}</span>
          </fieldset>
          <Field label={copy.document} hint={copy.documentHint}>
            <input className={INPUT_CLASS} maxLength={20} value={documentNumber} onChange={(event) => setDocumentNumber(event.target.value)} autoComplete="off" required />
          </Field>
          {motorized && (
            <div className="flex flex-col gap-3 rounded-xl border border-pi-violet-700/15 bg-pi-violet-50 p-3">
              <label className="flex items-start gap-2 text-sm">
                <input
                  type="checkbox"
                  className="mt-1 size-4 accent-pi-violet-700"
                  checked={licenseConfirmed}
                  onChange={(event) => setLicenseConfirmed(event.target.checked)}
                />
                <span>{copy.licenseConfirm}</span>
              </label>
              <Field label={copy.insurance}>
                <input className={INPUT_CLASS} maxLength={60} value={insurance} onChange={(event) => setInsurance(event.target.value)} autoComplete="off" required />
              </Field>
            </div>
          )}
          <Field label={copy.emergencyName}>
            <input className={INPUT_CLASS} maxLength={80} value={emergencyName} onChange={(event) => setEmergencyName(event.target.value)} required />
          </Field>
          <Field label={copy.emergencyPhone}>
            <input className={INPUT_CLASS} maxLength={20} inputMode="tel" value={emergencyPhone} onChange={(event) => setEmergencyPhone(event.target.value)} autoComplete="tel" required />
          </Field>
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <Button type="submit" className="w-full" disabled={!ready}>
            {copy.next}
          </Button>
        </form>
      ) : (
        <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
          <div className="rounded-xl border border-pi-violet-700/15 bg-pi-violet-50 p-3">
            <p className="flex items-center gap-1.5 text-sm font-semibold text-pi-violet-900">
              <ShieldCheck className="size-4 text-pi-violet-700" aria-hidden="true" />
              {copy.contractIntro}
            </p>
            <ol className="mt-2 flex list-decimal flex-col gap-2 pl-5 text-sm text-foreground">
              {copy.contractTerms.map((term) => (
                <li key={term}>{term}</li>
              ))}
            </ol>
            <p className="mt-2 text-xs text-muted-foreground">v. {RIDER_CONTRACT_VERSION}</p>
          </div>
          <label className="flex items-start gap-2 text-sm">
            <input
              type="checkbox"
              className="mt-1 size-4 accent-pi-violet-700"
              checked={acceptedContract}
              onChange={(event) => setAcceptedContract(event.target.checked)}
            />
            <span>{copy.acceptContract}</span>
          </label>
          <Field label={copy.signature} hint={copy.signatureHint}>
            <input
              className={`${INPUT_CLASS} font-semibold italic`}
              maxLength={80}
              value={signature}
              onChange={(event) => setSignature(event.target.value)}
              autoComplete="off"
              required
            />
          </Field>
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <div className="grid grid-cols-[auto_1fr] gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setError(null);
                setStep(1);
              }}
            >
              <ArrowLeft className="size-4" aria-hidden="true" />
              {copy.back}
            </Button>
            <Button type="submit" disabled={!ready}>
              {copy.sendRider}
            </Button>
          </div>
        </form>
      )}
    </div>
  );
}

/** Sign-up form of the Merchant or Rider access screen. */
export function RoleOnboardingForm({
  module,
  onEnterEvaluation,
}: {
  module: "merchant" | "rider";
  onEnterEvaluation: (username: string) => void;
}) {
  const { language } = useTranslation();
  const copy = COPY[language === "es" ? "es" : "en"];
  return module === "merchant" ? (
    <MerchantOnboardingForm copy={copy} onEnterEvaluation={onEnterEvaluation} />
  ) : (
    <RiderOnboardingForm copy={copy} onEnterEvaluation={onEnterEvaluation} />
  );
}
