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
import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { ArrowLeft, Bike, Car, CheckCircle2, FileSignature, ShieldCheck, Store } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { usePlatformConfig } from "@/contexts/platform-config-context";
import {
  saveRiderDocumentFile,
  useRiderOperations,
  type RiderVehicle,
} from "@/contexts/rider-operations-context";
import { useTranslation } from "@/lib/i18n";
import {
  ACTIVE_CITY,
  DIAL_CODES,
  type DialCode,
  type DocumentTypeId,
} from "@/lib/omnidrop/cities";
import type { StoreCategoryId } from "@/lib/omnidrop/data";

const STORAGE_KEY = "omnidrop_onboarding_applications";
/** Same-tab sync between components (storage events only reach other tabs). */
const CHANGE_EVENT = "omnidrop-onboarding-change";
/** Version of the demo operating agreement text shown in step 2. */
export const RIDER_CONTRACT_VERSION = "OD-RIDER-2026.11-v3";
/** Version of the merchant framework agreement shown at sign-up. */
export const MERCHANT_CONTRACT_VERSION = "OD-COM-2026.11-v1";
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
  /** Accepted agreement version and typed signature (missing in requests sent before contracts existed). */
  contractVersion?: string;
  signatureName?: string;
  signedAt?: number;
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
  /** Official document type (missing in sign-ups sent before this field). */
  documentType?: DocumentTypeId;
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
      (item.contractVersion === undefined || isText(item.contractVersion)) &&
      (item.signatureName === undefined || isText(item.signatureName)) &&
      (item.signedAt === undefined || isTime(item.signedAt)) &&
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
      (item.documentType === undefined ||
        ["dni", "nin", "aadhaar", "nric", "rrn", "passport", "license"].includes(item.documentType as string)) &&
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

/** Compares a typed signature with a name (spaces and case ignored). */
function sameName(value: string): string {
  return value.trim().replace(/\s+/g, " ").toLocaleLowerCase();
}

/**
 * Official ID document types. `pattern` checks the cleaned value (no spaces,
 * dots or dashes, upper case) with the public format of each document; it does
 * not verify that the document exists.
 */
const DOCUMENT_TYPES: {
  id: DocumentTypeId;
  short: string;
  label: { es: string; en: string };
  pattern: RegExp;
}[] = [
  {
    id: "dni",
    short: "DNI",
    label: { es: "DNI (Argentina / España)", en: "DNI (Argentina / Spain)" },
    // AR: 7-8 digits · ES: 8 digits + letter · NIE: X/Y/Z + 7 digits + letter.
    pattern: /^(\d{7,8}|\d{8}[A-Z]|[XYZ]\d{7}[A-Z])$/,
  },
  { id: "nin", short: "NIN", label: { es: "NIN — National ID (Nigeria)", en: "NIN — National ID (Nigeria)" }, pattern: /^\d{11}$/ },
  {
    id: "aadhaar",
    short: "Aadhaar/PAN",
    label: { es: "Aadhaar / PAN (India)", en: "Aadhaar / PAN (India)" },
    pattern: /^(\d{12}|[A-Z]{5}\d{4}[A-Z])$/,
  },
  { id: "nric", short: "NRIC/FIN", label: { es: "NRIC / FIN (Singapur)", en: "NRIC / FIN (Singapore)" }, pattern: /^[STFGM]\d{7}[A-Z]$/ },
  { id: "rrn", short: "RRN/ARC", label: { es: "RRN / ARC (Corea del Sur)", en: "RRN / ARC (South Korea)" }, pattern: /^\d{13}$/ },
  {
    id: "passport",
    short: "Passport",
    label: { es: "Pasaporte (UK / Internacional)", en: "Passport (UK / International)" },
    pattern: /^[A-Z0-9]{6,9}$/,
  },
  { id: "license", short: "Licencia", label: { es: "Licencia de conducir", en: "Driving licence" }, pattern: /^[A-Z0-9]{5,20}$/ },
];

/** Removes spaces, dots and dashes; upper case. */
function cleanDocument(value: string): string {
  return value.replace(/[\s.\-]/g, "").toUpperCase();
}

function isValidDocument(type: DocumentTypeId, value: string): boolean {
  const entry = DOCUMENT_TYPES.find((item) => item.id === type);
  return entry !== undefined && entry.pattern.test(cleanDocument(value));
}

/** Keeps only the document type and the last 3 characters of the number. */
function maskDocument(type: DocumentTypeId, value: string): string {
  const short = DOCUMENT_TYPES.find((item) => item.id === type)?.short ?? "ID";
  return `${short} •••${cleanDocument(value).slice(-3)}`;
}

/** National phone number: digits only (spaces, dashes and brackets removed). */
export function cleanPhone(value: string): string {
  return value.replace(/[\s()\-]/g, "");
}

/** 6 to 12 digits after the country prefix (E.164 allows 15 in total). */
export function isValidPhone(value: string): boolean {
  return /^\d{6,12}$/.test(cleanPhone(value));
}

/** Prefix and number as saved: "+54 2235551234". */
export function formatPhone(dialCode: DialCode, value: string): string {
  return `${dialCode} ${cleanPhone(value)}`;
}

/** Metadata of a chosen file (the content is never read or stored). */
interface AttachedFile {
  fileName: string;
  fileType: string;
  sizeBytes: number;
  /** The chosen file, saved in this browser on submit. */
  file: File;
  /** Temporary URL (URL.createObjectURL) to preview it in this page. */
  previewUrl: string;
}

const MAX_FILE_BYTES = 10 * 1024 * 1024;

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * File picker for a vehicle document (image or PDF, up to 10 MB). Shows the
 * attached file name and size as confirmation.
 */
function FileField({
  label,
  file,
  copy,
  onChange,
  onError,
}: {
  label: string;
  file: AttachedFile | null;
  copy: Copy;
  onChange: (file: AttachedFile | null) => void;
  onError: (message: string) => void;
}) {
  return (
    <div className="flex flex-col gap-1.5 text-sm font-medium">
      <label className="flex flex-col gap-1.5">
        {label}
        <input
          type="file"
          accept="image/*,.pdf"
          onChange={(event) => {
            const chosen = event.target.files?.[0];
            if (!chosen) return;
            const isImageOrPdf =
              chosen.type.startsWith("image/") ||
              chosen.type === "application/pdf" ||
              /\.pdf$/i.test(chosen.name);
            if (!isImageOrPdf) {
              event.target.value = "";
              onChange(null);
              onError(copy.fileTypeInvalid);
              return;
            }
            if (chosen.size > MAX_FILE_BYTES) {
              event.target.value = "";
              onChange(null);
              onError(copy.fileTooLarge);
              return;
            }
            onChange({
              fileName: chosen.name.slice(0, 200),
              fileType: chosen.type || "application/pdf",
              sizeBytes: chosen.size,
              file: chosen,
              previewUrl: URL.createObjectURL(chosen),
            });
          }}
          className="text-xs font-normal file:mr-3 file:rounded-lg file:border file:border-pi-violet-700/30 file:bg-white file:px-3 file:py-2 file:text-xs file:font-semibold file:text-pi-violet-700 hover:file:bg-pi-violet-50"
        />
      </label>
      {file && (
        <p
          role="status"
          className="flex items-center gap-1.5 rounded-lg bg-white px-2.5 py-1.5 text-xs font-semibold text-pi-violet-700"
        >
          <CheckCircle2 className="size-3.5 shrink-0" aria-hidden="true" />
          <span className="min-w-0 flex-1 break-all">
            {copy.fileAttached}: {file.fileName} · {formatFileSize(file.sizeBytes)}
          </span>
          <a
            href={file.previewUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="shrink-0 underline underline-offset-2"
          >
            {copy.filePreview}
          </a>
        </p>
      )}
    </div>
  );
}

/**
 * Phone field: compact country prefix selector plus the national number.
 * Each control has its own accessible name (one label cannot hold two).
 */
export function PhoneField({
  label,
  dialLabel,
  dialCode,
  onDialCodeChange,
  value,
  onChange,
  required = true,
  placeholder,
}: {
  label: string;
  dialLabel: string;
  dialCode: DialCode;
  onDialCodeChange: (code: DialCode) => void;
  value: string;
  onChange: (value: string) => void;
  /** F6.3: the customer's checkout phone is optional. */
  required?: boolean;
  placeholder?: string;
}) {
  return (
    <div className="flex flex-col gap-1.5 text-sm font-medium">
      <span aria-hidden="true">{label}</span>
      <div className="flex gap-2">
        <select
          aria-label={`${label} · ${dialLabel}`}
          value={dialCode}
          onChange={(event) => onDialCodeChange(event.target.value as DialCode)}
          className={`${INPUT_CLASS} w-[6.5rem] shrink-0 px-2`}
        >
          {DIAL_CODES.map(({ code, country }) => (
            <option key={code} value={code}>
              {code} {country}
            </option>
          ))}
        </select>
        <input
          aria-label={label}
          className={`${INPUT_CLASS} min-w-0 flex-1`}
          maxLength={20}
          inputMode="numeric"
          value={value}
          onChange={(event) => onChange(event.target.value)}
          autoComplete="tel-national"
          placeholder={placeholder}
          required={required}
        />
      </div>
    </div>
  );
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
    contact: "Teléfono de contacto",
    commissionTerms:
      "Leí y acepto el Acuerdo Marco de Comercio Adherido (versión {version}), incluida la comisión base de la plataforma de {percent}% por pedido entregado.",
    merchantSignature: "Firma digital: escribí el nombre completo del titular",
    merchantSignatureHint: "Debe coincidir con el nombre del titular. Se guarda con fecha, hora y la versión aceptada.",
    merchantSignatureMismatch: "La firma debe coincidir con el nombre del titular.",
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
    documentType: "Tipo de documento",
    document: "Número de documento",
    documentInvalid: "El número no coincide con el formato del tipo de documento elegido.",
    documentHint: "Solo se guardan los últimos 3 caracteres.",
    licenseConfirm: "Confirmo que tengo licencia de conducir vigente para este vehículo.",
    insurance: "Póliza de seguro de responsabilidad civil",
    emergencyName: "Contacto de emergencia (nombre)",
    emergencyPhone: "Teléfono de emergencia",
    phoneInvalid: "Ingresá solo el número (6 a 12 dígitos), sin el prefijo del país.",
    dialCode: "Prefijo del país",
    next: "Continuar",
    back: "Volver",
    acceptContract: "Leí completo y acepto el Contrato de Prestación Independiente y Seguridad Vial (versión {version}).",
    signature: "Firma digital: escribí tu nombre completo",
    signatureHint: "Debe coincidir con el nombre del paso 1. Se guarda con fecha y hora.",
    signatureMismatch: "La firma debe coincidir con tu nombre completo.",
    sendRider: "Firmar y enviar",
    riderSent: "Alta enviada",
    riderSentBody:
      "Tu documentación declarada y tu firma quedaron registradas y visibles en la ficha del repartidor en /admin, pendientes de verificación. Podés entrar en modo evaluación con el perfil Rider de demostración.",
    enterEvaluation: "Entrar en modo evaluación",
    vehicleRequirements: "Moto y Auto requieren licencia vigente y seguro de responsabilidad civil.",
    licenseFile: "Licencia de conducir vigente (frente/dorso o PDF)",
    insuranceFile: "Seguro de responsabilidad civil vigente y cédula/registro del vehículo",
    fileAttached: "Adjuntado",
    fileChange: "Cambiar archivo",
    filePreview: "Ver",
    fileTypeInvalid: "Solo se aceptan imágenes o PDF.",
    fileTooLarge: "El archivo supera los 10 MB.",
    documentsRequired: "Con Moto o Auto tenés que adjuntar la licencia y el seguro para continuar.",
    kycNote: "En producción estos documentos se validan con Pi KYC y una verificación documental. En esta demo el archivo no se sube ni se guarda: solo se registran su nombre, tipo y tamaño para la revisión en /admin.",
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
    contact: "Contact phone",
    commissionTerms:
      "I have read and accept the Adherent Store Framework Agreement (version {version}), including the base platform commission of {percent}% per delivered order.",
    merchantSignature: "Digital signature: type the owner's full name",
    merchantSignatureHint: "It must match the owner name. It is saved with date, time and the accepted version.",
    merchantSignatureMismatch: "The signature must match the owner name.",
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
    documentType: "Document type",
    document: "Document number",
    documentInvalid: "The number does not match the format of the selected document type.",
    documentHint: "Only the last 3 characters are kept.",
    licenseConfirm: "I confirm I hold a valid driving licence for this vehicle.",
    insurance: "Third-party liability insurance policy",
    emergencyName: "Emergency contact (name)",
    emergencyPhone: "Emergency phone",
    phoneInvalid: "Enter only the phone number (6 to 12 digits), without the country prefix.",
    dialCode: "Country prefix",
    next: "Continue",
    back: "Back",
    acceptContract: "I have read in full and accept the Independent Service and Road Safety Agreement (version {version}).",
    signature: "Digital signature: type your full name",
    signatureHint: "It must match the name in step 1. It is saved with date and time.",
    signatureMismatch: "The signature must match your full name.",
    sendRider: "Sign and send",
    riderSent: "Sign-up sent",
    riderSentBody:
      "Your declared documents and signature are recorded and visible in the rider file in /admin, pending verification. You can enter evaluation mode with the demo Rider profile.",
    enterEvaluation: "Enter evaluation mode",
    vehicleRequirements: "Motorcycle and Car require a valid licence and liability insurance.",
    licenseFile: "Valid driving licence (front/back or PDF)",
    insuranceFile: "Valid third-party liability insurance and vehicle registration",
    fileAttached: "Attached",
    fileChange: "Change file",
    filePreview: "View",
    fileTypeInvalid: "Only images or PDF files are accepted.",
    fileTooLarge: "The file is larger than 10 MB.",
    documentsRequired: "With a motorcycle or car you must attach the licence and the insurance to continue.",
    kycNote: "In production these documents are validated with Pi KYC and a document check. In this demo the file is not uploaded or stored: only its name, type and size are recorded for review in /admin.",
  },
};

type Copy = (typeof COPY)["es"];

/* ------------------------------------------------------------------ */
/* Full agreements shown before signing. Demo text prepared for the    */
/* pilot: a lawyer must review it before using it with real people.    */
/* No real payments, escrow or insurance are promised.                 */
/* ------------------------------------------------------------------ */

interface ContractClause {
  heading: string;
  items: string[];
}

interface ContractText {
  title: string;
  preamble: string;
  clauses: ContractClause[];
  closing: string;
}

const CONTRACTS: Record<"es" | "en", { merchant: ContractText; rider: ContractText }> = {
  es: {
    merchant: {
      title: "Acuerdo Marco de Comercio Adherido",
      preamble:
        "Este acuerdo regula cómo el comercio vende a través de OmniDrop π. Al firmarlo, el titular declara tener facultades para obligar al comercio y que los datos cargados son verdaderos.",
      clauses: [
        {
          heading: "1. Calidad, higiene y empaque sellado",
          items: [
            "El comercio cuenta con las habilitaciones municipales y bromatológicas que exige su actividad y las mantiene vigentes.",
            "Prepara y manipula los productos según las normas de higiene y seguridad alimentaria aplicables, y es responsable de su calidad e inocuidad.",
            "Entrega cada pedido en un empaque cerrado y sellado (precinto, cinta o bolsa cerrada), separando alimentos de productos no alimenticios y fríos de calientes.",
            "Informa en la descripción del producto los alérgenos y advertencias que correspondan.",
          ],
        },
        {
          heading: "2. Stock actualizado y tiempos de preparación",
          items: [
            "Mantiene el menú al día y marca \"Agotado\" apenas un producto falta, para evitar cancelaciones.",
            "Al aceptar un pedido declara un tiempo de preparación realista y lo cumple.",
            "Si no puede atender, usa \"Pausado por demanda\" o \"Cerrado\"; los pedidos ya aceptados deben completarse.",
            "Las cancelaciones reiteradas por falta de stock o demoras pueden generar pausas preventivas, informadas y con derecho a descargo.",
          ],
        },
        {
          heading: "3. Entrega mediante PIN/QR y faltantes de cocina",
          items: [
            "El pedido se entrega al repartidor solo después de validar el PIN/QR de retiro; desde ese momento la custodia pasa al repartidor.",
            "Faltantes, cambios o errores de preparación son responsabilidad del comercio. Tras revisarlos, OmniDrop puede reintegrar al cliente y descontarlo de lo que corresponda al comercio.",
            "El comercio colabora con la información que se le pida para resolver reclamos e incidencias.",
          ],
        },
        {
          heading: "4. Liquidación en Pi Network, comisión y publicidad opcional",
          items: [
            "Los precios se publican en moneda local; al pagar se convierten a Pi con la tasa bloqueada en ese momento (Rate Lock).",
            "La plataforma cobra una comisión base de {percent}% por pedido entregado. OmniDrop puede cambiarla avisando con anticipación; el cambio no afecta pedidos ya aceptados.",
            "La liquidación al comercio se hará en Pi Network según el procedimiento que OmniDrop publique y que el comercio acepte. En esta demo no hay pagos reales: los montos son cálculos locales.",
            "Las promociones y el Posicionamiento Destacado son opcionales, requieren aprobación de OmniDrop y su precio y duración se informan antes de contratarlos.",
          ],
        },
        {
          heading: "5. Protección de datos y cumplimiento normativo local",
          items: [
            "Usa los datos de clientes y repartidores solo para preparar y entregar el pedido; no los guarda para otros fines ni los comparte.",
            "Cumple la normativa local aplicable: defensa del consumidor, protección de datos personales, facturación e impuestos, que están a su cargo.",
            "OmniDrop puede pausar o dar de baja al comercio ante incumplimientos graves, informando el motivo y dando oportunidad de descargo.",
          ],
        },
      ],
      closing:
        "Texto de demostración para el piloto: antes de usarlo con comercios reales debe revisarlo un abogado. La firma de esta demo es el nombre escrito con fecha, hora y versión; no es una firma electrónica con validez legal.",
    },
    rider: {
      title: "Contrato de Prestación Independiente y Seguridad Vial para Riders",
      preamble:
        "Este contrato regula cómo el repartidor (rider) presta servicios de entrega a través de OmniDrop π. Al firmarlo, declara que los datos y documentos informados son verdaderos y que los mantendrá vigentes.",
      clauses: [
        {
          heading: "1. Relación autónoma e independiente",
          items: [
            "El rider presta el servicio de forma autónoma: decide cuándo conectarse y puede aceptar o rechazar pedidos.",
            "No hay horario obligatorio, exclusividad ni subordinación. Entre el rider y OmniDrop o los comercios no existe relación laboral ni de dependencia.",
            "El rider es responsable de sus obligaciones fiscales y de la inscripción tributaria que corresponda a su actividad.",
          ],
        },
        {
          heading: "2. Seguridad vial obligatoria",
          items: [
            "En cada entrega usa casco homologado y elementos reflectivos, y mantiene luces y frenos en buen estado.",
            "Respeta las normas de tránsito, no usa el celular mientras conduce y nunca conduce bajo los efectos del alcohol u otras sustancias.",
            "Con moto o auto: licencia de conducir vigente de la categoría correspondiente, seguro obligatorio de responsabilidad civil vigente y documentación del vehículo al día.",
            "Con bicicleta se recomienda un seguro de accidentes personales.",
          ],
        },
        {
          heading: "3. Custodia estricta con PIN/QR y protocolo ante incidencias",
          items: [
            "Retira el pedido solo validando el PIN/QR del comercio y lo entrega solo validando el PIN/QR del cliente. La custodia va desde el retiro hasta la entrega.",
            "No abre ni manipula empaques sellados, no entrega a terceros y no deja el pedido sin validación.",
            "Protocolo ante incidencias: ante cualquier problema (dirección errónea, cliente ausente, empaque dañado, accidente) reporta la incidencia en la app antes de dejar el pedido y sigue las indicaciones de Soporte.",
            "Una entrega confirmada sin PIN/QR o un pedido perdido por negligencia puede generar una revisión y las medidas de la cláusula 4.",
          ],
        },
        {
          heading: "4. Métricas, grupos semanales y pausas preventivas",
          items: [
            "Se miden aceptación, cumplimiento de turnos, puntualidad e incidencias para operar con calidad; el rider puede consultarlas en su panel.",
            "Cada semana los riders se ubican en un grupo del 1 (mejor) al 6 según esas métricas; el grupo define cuándo se le abre la reserva de turnos. Sin historial se empieza en el grupo 4.",
            "Rechazos reiterados o incumplimientos pueden generar pausas preventivas temporales, siempre informadas y apelables ante Soporte.",
            "En una emergencia la prioridad es la seguridad personal: usar la ayuda de la app y los números de emergencia locales. Ningún pedido justifica un riesgo.",
          ],
        },
        {
          heading: "5. Responsabilidad civil y cumplimiento normativo local",
          items: [
            "El rider responde por los daños que cause a terceros durante la entrega y mantiene vigente el seguro obligatorio que exige su vehículo. En esta etapa piloto OmniDrop no provee seguros.",
            "OmniDrop no responde por daños causados por infracciones de tránsito o incumplimientos del rider, salvo lo que disponga la ley aplicable.",
            "Cumple la normativa local de tránsito, impuestos y datos personales: usa los datos del cliente solo para completar la entrega y nunca los guarda ni comparte.",
            "Las ganancias se calculan con la tarifa vigente informada en la app. En esta demo no hay pagos reales: los montos son cálculos locales.",
          ],
        },
      ],
      closing:
        "Texto de demostración para el piloto: antes de usarlo con riders reales debe revisarlo un abogado. La firma de esta demo es el nombre escrito con fecha, hora y versión; no es una firma electrónica con validez legal.",
    },
  },
  en: {
    merchant: {
      title: "Adherent Store Framework Agreement",
      preamble:
        "This agreement governs how the store sells through OmniDrop π. By signing, the owner declares they can bind the store and that the data entered is true.",
      clauses: [
        {
          heading: "1. Quality, hygiene and sealed packaging",
          items: [
            "The store holds the municipal and food-safety permits its activity requires and keeps them valid.",
            "It prepares and handles products following the applicable hygiene and food-safety rules and is responsible for their quality and safety.",
            "Every order is handed over in closed, sealed packaging (seal, tape or closed bag), keeping food apart from non-food items and cold apart from hot.",
            "Allergens and warnings are stated in the product description when relevant.",
          ],
        },
        {
          heading: "2. Up-to-date stock and preparation times",
          items: [
            "The menu is kept current and a product is marked \"Sold out\" as soon as it runs out, to avoid cancellations.",
            "When accepting an order the store states a realistic preparation time and meets it.",
            "If it cannot serve, it uses \"Paused by demand\" or \"Closed\"; orders already accepted must be completed.",
            "Repeated cancellations for missing stock or delays may lead to preventive pauses, always notified and open to a response.",
          ],
        },
        {
          heading: "3. Hand-over with PIN/QR and kitchen shortages",
          items: [
            "The order is handed to the rider only after validating the pickup PIN/QR; from then on the rider has custody.",
            "Missing items, changes or preparation errors are the store's responsibility. After review, OmniDrop may refund the customer and deduct it from what the store is owed.",
            "The store helps with the information requested to solve claims and incidents.",
          ],
        },
        {
          heading: "4. Settlement on Pi Network, commission and optional advertising",
          items: [
            "Prices are shown in local currency; at payment they are converted to Pi at the rate locked at that moment (Rate Lock).",
            "The platform charges a base commission of {percent}% per delivered order. OmniDrop may change it with prior notice; changes do not affect orders already accepted.",
            "Settlement to the store will be made on Pi Network under the procedure OmniDrop publishes and the store accepts. In this demo there are no real payments: amounts are local calculations.",
            "Promotions and Featured Placement are optional, require OmniDrop approval, and their price and length are stated before hiring them.",
          ],
        },
        {
          heading: "5. Data protection and local compliance",
          items: [
            "Customer and rider data is used only to prepare and deliver the order; it is not kept for other purposes or shared.",
            "The store complies with applicable local rules: consumer protection, personal data protection, invoicing and taxes, which are its own responsibility.",
            "OmniDrop may pause or remove the store for serious breaches, stating the reason and allowing a response.",
          ],
        },
      ],
      closing:
        "Demo text for the pilot: a lawyer must review it before using it with real stores. The signature in this demo is the typed name with date, time and version; it is not a legally valid electronic signature.",
    },
    rider: {
      title: "Independent Service and Road Safety Agreement for Riders",
      preamble:
        "This agreement governs how the rider provides delivery services through OmniDrop π. By signing, the rider declares that the data and documents provided are true and will be kept valid.",
      clauses: [
        {
          heading: "1. Autonomous, independent relationship",
          items: [
            "The rider provides the service autonomously: they decide when to connect and may accept or decline orders.",
            "There is no mandatory schedule, exclusivity or subordination. There is no employment or dependency relationship between the rider and OmniDrop or the stores.",
            "The rider is responsible for their own tax obligations and the tax registration their activity requires.",
          ],
        },
        {
          heading: "2. Mandatory road safety",
          items: [
            "On every delivery the rider wears an approved helmet and reflective gear and keeps lights and brakes in good condition.",
            "The rider follows traffic rules, does not use the phone while riding or driving, and never rides under the influence of alcohol or other substances.",
            "With a motorcycle or car: a valid driving licence of the right class, valid compulsory third-party liability insurance and up-to-date vehicle papers.",
            "With a bicycle, personal accident insurance is recommended.",
          ],
        },
        {
          heading: "3. Strict PIN/QR order custody and incident protocol",
          items: [
            "The rider picks up only after validating the store PIN/QR and delivers only after validating the customer PIN/QR. Custody runs from pickup to delivery.",
            "Sealed packaging is never opened or handled, and orders are not handed to third parties or left unattended without validation.",
            "Incident protocol: for any problem (wrong address, absent customer, damaged packaging, accident) the rider reports it in the app before leaving the order and follows Support's instructions.",
            "A delivery confirmed without the PIN/QR, or a lost order through negligence, may lead to a review and to the measures in clause 4.",
          ],
        },
        {
          heading: "4. Metrics, weekly groups and preventive pauses",
          items: [
            "Acceptance, shift compliance, punctuality and incidents are measured to operate with quality; the rider can see them in their panel.",
            "Each week riders are placed in a group from 1 (best) to 6 based on those metrics; the group defines when shift booking opens for them. Without history they start in group 4.",
            "Repeated declines or breaches may lead to temporary preventive pauses, always notified and open to appeal through Support.",
            "In an emergency personal safety comes first: use the in-app help and local emergency numbers. No order justifies a risk.",
          ],
        },
        {
          heading: "5. Civil liability and local compliance",
          items: [
            "The rider is responsible for damage they cause to third parties while delivering and keeps valid the compulsory insurance their vehicle requires. In this pilot stage OmniDrop does not provide insurance.",
            "OmniDrop is not liable for damage caused by traffic violations or breaches by the rider, except as the applicable law provides.",
            "The rider complies with local traffic, tax and personal data rules: customer data is used only to complete the delivery and is never kept or shared.",
            "Earnings are calculated with the current rate shown in the app. In this demo there are no real payments: amounts are local calculations.",
          ],
        },
      ],
      closing:
        "Demo text for the pilot: a lawyer must review it before using it with real riders. The signature in this demo is the typed name with date, time and version; it is not a legally valid electronic signature.",
    },
  },
};

const MODAL_COPY = {
  es: {
    open: "Leer y aceptar contrato completo",
    pending: "Pendiente de lectura",
    accepted: "Leído y aceptado ✓",
    reread: "Volver a leer",
    progress: "Lectura",
    scrollHint: "Bajá hasta el final del contrato para habilitar la aceptación.",
    accept: "He leído y acepto el contrato",
    close: "Cerrar",
  },
  en: {
    open: "Read and accept the full agreement",
    pending: "Not read yet",
    accepted: "Read and accepted ✓",
    reread: "Read again",
    progress: "Read",
    scrollHint: "Scroll to the end of the agreement to enable acceptance.",
    accept: "I have read and accept the agreement",
    close: "Close",
  },
};

/**
 * Agreement opened in a dedicated modal (shared by Merchant and Rider). The
 * accept button stays disabled until the reader scrolls to the end; if the
 * whole text fits without scrolling it is enabled right away.
 */
function ContractModal({
  contract,
  version,
  percent,
  accepted,
  onAccept,
}: {
  contract: ContractText;
  version: string;
  percent?: number;
  accepted: boolean;
  onAccept: () => void;
}) {
  const { language } = useTranslation();
  const copy = MODAL_COPY[language === "es" ? "es" : "en"];
  const [open, setOpen] = useState(false);
  const [progress, setProgress] = useState(0);
  const [reachedEnd, setReachedEnd] = useState(false);
  const bodyRef = useRef<HTMLDivElement | null>(null);
  const fill = (text: string) => (percent === undefined ? text : text.replace("{percent}", String(percent)));

  const measure = useCallback(() => {
    const body = bodyRef.current;
    if (!body) return;
    const scrollable = body.scrollHeight - body.clientHeight;
    // Fallback: text that fits without scrolling counts as fully read.
    const ratio = scrollable <= 8 ? 1 : Math.min(1, body.scrollTop / scrollable);
    setProgress(ratio);
    if (scrollable <= 8 || body.scrollTop >= scrollable - 8) setReachedEnd(true);
  }, []);

  useEffect(() => {
    if (!open) return;
    setProgress(0);
    setReachedEnd(false);
    // Measure once the modal content is laid out (it mounts in a portal).
    const frame = window.requestAnimationFrame(() => window.requestAnimationFrame(measure));
    window.addEventListener("resize", measure);
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener("resize", measure);
    };
  }, [measure, open]);

  return (
    <>
      <div className="flex flex-col gap-2 rounded-xl border border-pi-violet-700/15 bg-pi-violet-50 p-3">
        <div className="flex items-start justify-between gap-2">
          <div className="flex min-w-0 items-start gap-2">
            <ShieldCheck className="mt-0.5 size-4 shrink-0 text-pi-violet-700" aria-hidden="true" />
            <div className="min-w-0">
              <p className="text-sm font-bold text-pi-violet-900">{contract.title}</p>
              <p className="text-xs text-muted-foreground">v. {version}</p>
            </div>
          </div>
          <span
            className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold ${
              accepted ? "bg-pi-violet-700 text-white" : "bg-pi-gold-100 text-pi-gold-700"
            }`}
          >
            {accepted ? copy.accepted : copy.pending}
          </span>
        </div>
        <Button
          type="button"
          variant={accepted ? "outline" : "default"}
          className="w-full"
          onClick={() => setOpen(true)}
        >
          <FileSignature className="size-4" aria-hidden="true" />
          {accepted ? copy.reread : copy.open}
        </Button>
      </div>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent
          showCloseButton={false}
          className="flex max-h-[90dvh] max-w-[min(28rem,calc(100%-2rem))] flex-col gap-0 overflow-hidden rounded-2xl p-0 sm:max-w-[min(28rem,calc(100%-2rem))]"
        >
          <DialogHeader className="border-b border-border p-4 text-left">
            <DialogTitle className="text-base font-bold leading-snug text-pi-violet-900">
              {contract.title}
            </DialogTitle>
            <DialogDescription className="text-xs">v. {version}</DialogDescription>
            <div className="mt-1 flex items-center gap-2">
              <div
                role="progressbar"
                aria-label={copy.progress}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={Math.round(progress * 100)}
                className="h-1.5 flex-1 overflow-hidden rounded-full bg-pi-violet-100"
              >
                <div
                  className="h-full rounded-full bg-pi-violet-700 transition-[width] duration-150"
                  style={{ width: `${Math.round(progress * 100)}%` }}
                />
              </div>
              <span className="w-10 text-right text-xs font-semibold tabular-nums text-pi-violet-700">
                {Math.round(progress * 100)}%
              </span>
            </div>
          </DialogHeader>
          {/* Scrollable body; tabIndex lets keyboard users scroll it. */}
          <div
            ref={bodyRef}
            tabIndex={0}
            onScroll={measure}
            className="min-h-0 flex-1 overflow-y-auto p-4 text-sm leading-relaxed focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-pi-violet-700"
          >
            <p>{contract.preamble}</p>
            {contract.clauses.map((clause) => (
              <div key={clause.heading} className="mt-4">
                <h3 className="font-semibold text-pi-violet-900">{clause.heading}</h3>
                <ul className="mt-1 flex list-disc flex-col gap-1.5 pl-5">
                  {clause.items.map((item) => (
                    <li key={item}>{fill(item)}</li>
                  ))}
                </ul>
              </div>
            ))}
            <p className="mt-4 text-xs text-muted-foreground">{contract.closing}</p>
          </div>
          <div className="flex flex-col gap-2 border-t border-border p-4">
            {!reachedEnd && (
              <p role="status" className="text-center text-xs text-muted-foreground">
                {copy.scrollHint}
              </p>
            )}
            <Button
              type="button"
              disabled={!reachedEnd}
              onClick={() => {
                onAccept();
                setOpen(false);
              }}
              className="w-full"
            >
              {copy.accept}
            </Button>
            <Button type="button" variant="ghost" size="sm" onClick={() => setOpen(false)}>
              {copy.close}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}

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
  contract,
  onEnterEvaluation,
}: {
  copy: Copy;
  contract: ContractText;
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
  // Prefix of the active city (switching city reloads the page).
  const [contactDial, setContactDial] = useState<DialCode>(ACTIVE_CITY.dialCode);
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [signature, setSignature] = useState("");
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
    if (!isValidPhone(contact)) {
      setError(copy.phoneInvalid);
      return;
    }
    if (sameName(signature) !== sameName(ownerName)) {
      setError(copy.merchantSignatureMismatch);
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
      contact: formatPhone(contactDial, contact),
      commissionPercent: config.platformCommissionPercent,
      termsAcceptedAt: Date.now(),
      contractVersion: MERCHANT_CONTRACT_VERSION,
      signatureName: signature.trim().slice(0, 80),
      signedAt: Date.now(),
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
      <PhoneField
        label={copy.contact}
        dialLabel={copy.dialCode}
        dialCode={contactDial}
        onDialCodeChange={setContactDial}
        value={contact}
        onChange={setContact}
      />
      {/* The agreement opens in a dedicated modal; signing and sending are
          enabled only after reading it to the end and accepting it. */}
      <ContractModal
        contract={contract}
        version={MERCHANT_CONTRACT_VERSION}
        percent={config.platformCommissionPercent}
        accepted={acceptedTerms}
        onAccept={() => {
          setAcceptedTerms(true);
          setError(null);
        }}
      />
      {acceptedTerms && (
        <p className="text-xs text-muted-foreground">
          {copy.commissionTerms
            .replace("{version}", MERCHANT_CONTRACT_VERSION)
            .replace("{percent}", String(config.platformCommissionPercent))}
        </p>
      )}
      <Field label={copy.merchantSignature} hint={copy.merchantSignatureHint}>
        <input
          className={`${INPUT_CLASS} font-semibold italic disabled:opacity-60`}
          maxLength={80}
          value={signature}
          onChange={(event) => setSignature(event.target.value)}
          autoComplete="off"
          disabled={!acceptedTerms}
          required
        />
      </Field>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <Button type="submit" className="w-full" disabled={!ready || !acceptedTerms}>
        {copy.sendMerchant}
      </Button>
    </form>
  );
}

function RiderOnboardingForm({
  copy,
  contract,
  onEnterEvaluation,
}: {
  copy: Copy;
  contract: ContractText;
  onEnterEvaluation: (username: string) => void;
}) {
  const { updateRiderProfile, signIndependentAgreement, submitRiderDocuments } = useRiderOperations();
  const { ready, isUsernameTaken, submitRider } = useOnboardingApplications();
  const [step, setStep] = useState<1 | 2>(1);
  const [fullName, setFullName] = useState("");
  const [piUsername, setPiUsername] = useState("");
  const [vehicle, setVehicle] = useState<RiderVehicle>("bike");
  // Typical document and phone prefix of the active city (switching city
  // reloads the page, so these follow it).
  const [documentType, setDocumentType] = useState<DocumentTypeId>(ACTIVE_CITY.defaultDocType);
  const [documentNumber, setDocumentNumber] = useState("");
  const [emergencyDial, setEmergencyDial] = useState<DialCode>(ACTIVE_CITY.dialCode);
  const { language: uiLanguage } = useTranslation();
  const docLang = uiLanguage === "es" ? "es" : "en";
  const [licenseConfirmed, setLicenseConfirmed] = useState(false);
  const [insurance, setInsurance] = useState("");
  // Vehicle documents (metadata only; the file is not uploaded in the demo).
  const [licenseFile, setLicenseFile] = useState<AttachedFile | null>(null);
  const [insuranceFile, setInsuranceFile] = useState<AttachedFile | null>(null);
  const [submitting, setSubmitting] = useState(false);
  // Release the temporary preview URLs when a file is replaced or the form closes.
  useEffect(() => () => {
    if (licenseFile) URL.revokeObjectURL(licenseFile.previewUrl);
  }, [licenseFile]);
  useEffect(() => () => {
    if (insuranceFile) URL.revokeObjectURL(insuranceFile.previewUrl);
  }, [insuranceFile]);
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
      !documentNumber.trim() ||
      !emergencyPhone.trim() ||
      (motorized && (!licenseConfirmed || insurance.trim().length < 4))
    ) {
      return copy.required;
    }
    if (!isValidDocument(documentType, documentNumber)) return copy.documentInvalid;
    if (!isValidPhone(emergencyPhone)) return copy.phoneInvalid;
    if (motorized && (!licenseFile || !insuranceFile)) return copy.documentsRequired;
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

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting) return;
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
      documentMasked: maskDocument(documentType, documentNumber),
      documentType,
      licenseConfirmed: motorized && licenseConfirmed,
      insurancePolicyNumber: policy,
      emergencyContactName: emergencyName.trim().slice(0, 80),
      emergencyContactPhone: formatPhone(emergencyDial, emergencyPhone),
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
    // Document verification state for /admin: bike "not_required",
    // motorcycle and car "pending_review" with the attached files. Each file
    // is saved in this browser (IndexedDB) so /admin can open it; if saving
    // fails, only its name, type and size are recorded.
    const toMeta = async (kind: "license" | "insurance", attached: AttachedFile) => {
      let fileId: string | undefined;
      try {
        fileId = await saveRiderDocumentFile(attached.file);
      } catch (saveError) {
        console.error("Could not save the document file in this browser:", saveError);
      }
      return {
        kind,
        fileName: attached.fileName,
        fileType: attached.fileType,
        sizeBytes: attached.sizeBytes,
        ...(fileId ? { fileId } : {}),
      };
    };
    setSubmitting(true);
    const documents =
      motorized && licenseFile && insuranceFile
        ? await Promise.all([toMeta("license", licenseFile), toMeta("insurance", insuranceFile)])
        : [];
    submitRiderDocuments(riderId, vehicle, documents);
    setSubmitting(false);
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
          <Field label={copy.documentType}>
            <select
              className={INPUT_CLASS}
              value={documentType}
              onChange={(event) => setDocumentType(event.target.value as DocumentTypeId)}
            >
              {DOCUMENT_TYPES.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.label[docLang]}
                </option>
              ))}
            </select>
          </Field>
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
              {/* Mandatory vehicle documents (motorcycle and car). */}
              <FileField
                label={copy.licenseFile}
                file={licenseFile}
                copy={copy}
                onChange={(file) => {
                  setLicenseFile(file);
                  setError(null);
                }}
                onError={setError}
              />
              <FileField
                label={copy.insuranceFile}
                file={insuranceFile}
                copy={copy}
                onChange={(file) => {
                  setInsuranceFile(file);
                  setError(null);
                }}
                onError={setError}
              />
              <p className="text-xs text-muted-foreground">{copy.kycNote}</p>
            </div>
          )}
          <Field label={copy.emergencyName}>
            <input className={INPUT_CLASS} maxLength={80} value={emergencyName} onChange={(event) => setEmergencyName(event.target.value)} required />
          </Field>
          <PhoneField
            label={copy.emergencyPhone}
            dialLabel={copy.dialCode}
            dialCode={emergencyDial}
            onDialCodeChange={setEmergencyDial}
            value={emergencyPhone}
            onChange={setEmergencyPhone}
          />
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
          {/* The agreement opens in a dedicated modal; signing and sending
              are enabled only after reading it to the end and accepting it. */}
          <ContractModal
            contract={contract}
            version={RIDER_CONTRACT_VERSION}
            accepted={acceptedContract}
            onAccept={() => {
              setAcceptedContract(true);
              setError(null);
            }}
          />
          {acceptedContract && (
            <p className="text-xs text-muted-foreground">
              {copy.acceptContract.replace("{version}", RIDER_CONTRACT_VERSION)}
            </p>
          )}
          <Field label={copy.signature} hint={copy.signatureHint}>
            <input
              className={`${INPUT_CLASS} font-semibold italic disabled:opacity-60`}
              maxLength={80}
              value={signature}
              onChange={(event) => setSignature(event.target.value)}
              autoComplete="off"
              disabled={!acceptedContract}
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
            <Button type="submit" disabled={!ready || !acceptedContract || submitting}>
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
  const lang = language === "es" ? "es" : "en";
  const copy = COPY[lang];
  return module === "merchant" ? (
    <MerchantOnboardingForm copy={copy} contract={CONTRACTS[lang].merchant} onEnterEvaluation={onEnterEvaluation} />
  ) : (
    <RiderOnboardingForm copy={copy} contract={CONTRACTS[lang].rider} onEnterEvaluation={onEnterEvaluation} />
  );
}
