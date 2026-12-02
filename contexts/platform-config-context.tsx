"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import { DEFAULT_PRICING_CONFIG } from "@/lib/omnidrop/pricing";
import { useSharedStateSync, type SharedSections } from "@/lib/omnidrop/shared-state-client";

const STORAGE_KEY = "platform_config";

export interface PlatformConfig {
  platformCommissionPercent: number;
  /**
   * Rider fee by trip distance (Bloque 3B), like real delivery apps:
   * tier 1 up to 2 km (~20 blocks) = riderBaseFeePi; tier 2 from 2 to 4 km
   * = riderTier2FeePi; tier 3 over 4 km = riderTier3FeePi plus
   * riderExtraPerKmPi for every km past 4. Orders keep their own snapshot.
   */
  riderBaseFeePi: number;
  riderTier2FeePi: number;
  riderTier3FeePi: number;
  riderExtraPerKmPi: number;
  piExchangeRate: number;
  /**
   * OmniDrop treasury (Bloque 3B): the whole commission goes to OmniDrop.
   * Orientative internal budget set by the Owner; the Owner/founder margin
   * is the rest (100 - operations - reserve).
   */
  treasuryOperationsPercent: number;
  treasuryReservePercent: number;
  actorStatuses: Record<string, boolean>;
}

/** Standard orientative treasury budget: 40 / 30 / 30. */
export const DEFAULT_TREASURY_BUDGET = {
  treasuryOperationsPercent: 40,
  treasuryReservePercent: 30,
} as const;

/** Pricing defaults live in lib/omnidrop/pricing.ts (shared with the server quote). */
export const DEFAULT_PLATFORM_CONFIG: PlatformConfig = {
  ...DEFAULT_PRICING_CONFIG,
  ...DEFAULT_TREASURY_BUDGET,
  actorStatuses: {},
};

interface PlatformConfigContextValue {
  config: PlatformConfig;
  ready: boolean;
  storageError: string | null;
  updateConfig: (patch: Partial<PlatformConfig>) => void;
  isActorActive: (actorId: string) => boolean;
  setActorActive: (actorId: string, active: boolean) => void;
}

const PlatformConfigContext = createContext<PlatformConfigContextValue | undefined>(
  undefined,
);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseStoredConfig(serialized: string): PlatformConfig {
  const parsed: unknown = JSON.parse(serialized);
  if (!isRecord(parsed)) {
    throw new Error("La configuración guardada no tiene un formato válido.");
  }

  // Older saved configs may still carry riderBonusPerKmPi (linear bonus
  // before Bloque 3B): it is ignored and the new fields take their defaults.
  const numericFields = [
    "platformCommissionPercent",
    "riderBaseFeePi",
    "riderTier2FeePi",
    "riderTier3FeePi",
    "riderExtraPerKmPi",
    "piExchangeRate",
    "treasuryOperationsPercent",
    "treasuryReservePercent",
  ] as const;
  const config: PlatformConfig = {
    ...DEFAULT_PLATFORM_CONFIG,
    actorStatuses: {},
  };

  for (const field of numericFields) {
    const storedValue = parsed[field];
    if (storedValue !== undefined) {
      if (typeof storedValue !== "number" || !Number.isFinite(storedValue)) {
        throw new Error(`El valor guardado para ${field} no es válido.`);
      }
      config[field] = storedValue;
    }
  }

  const statuses = parsed.actorStatuses;
  if (statuses !== undefined) {
    if (!isRecord(statuses)) {
      throw new Error("Los estados de actores guardados no tienen un formato válido.");
    }
    for (const [actorId, active] of Object.entries(statuses)) {
      if (typeof active !== "boolean") {
        throw new Error(`El estado guardado para ${actorId} no es válido.`);
      }
      config.actorStatuses[actorId] = active;
    }
  }

  const validationError = validateConfig(config);
  if (validationError) {
    throw new Error(validationError);
  }

  return config;
}

function validateConfig(config: PlatformConfig): string | null {
  if (
    !Number.isFinite(config.platformCommissionPercent) ||
    !Number.isFinite(config.riderBaseFeePi) ||
    !Number.isFinite(config.riderTier2FeePi) ||
    !Number.isFinite(config.riderTier3FeePi) ||
    !Number.isFinite(config.riderExtraPerKmPi) ||
    !Number.isFinite(config.piExchangeRate) ||
    !Number.isFinite(config.treasuryOperationsPercent) ||
    !Number.isFinite(config.treasuryReservePercent)
  ) {
    return "Todos los valores de plataforma deben ser números válidos.";
  }
  if (config.platformCommissionPercent < 0 || config.platformCommissionPercent > 100) {
    return "La comisión de plataforma debe estar entre 0% y 100%.";
  }
  if (
    config.riderBaseFeePi < 0 ||
    config.riderTier2FeePi < 0 ||
    config.riderTier3FeePi < 0 ||
    config.riderExtraPerKmPi < 0
  ) {
    return "Las tarifas del repartidor no pueden ser negativas.";
  }
  if (
    config.treasuryOperationsPercent < 0 ||
    config.treasuryReservePercent < 0 ||
    config.treasuryOperationsPercent + config.treasuryReservePercent > 100
  ) {
    return "Las partidas de tesorería deben estar entre 0% y 100% y sumar como máximo 100%.";
  }
  if (config.piExchangeRate <= 0) {
    return "La tasa de cambio Pi debe ser mayor que cero.";
  }
  return null;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "Error desconocido de almacenamiento.";
}

export function PlatformConfigProvider({ children }: { children: ReactNode }) {
  const [config, setConfig] = useState(DEFAULT_PLATFORM_CONFIG);
  const [ready, setReady] = useState(false);
  const [storageError, setStorageError] = useState<string | null>(null);

  useEffect(() => {
    try {
      const serialized = window.localStorage.getItem(STORAGE_KEY);
      if (serialized !== null) {
        setConfig(parseStoredConfig(serialized));
      } else {
        window.localStorage.setItem(
          STORAGE_KEY,
          JSON.stringify(DEFAULT_PLATFORM_CONFIG),
        );
      }
    } catch (error) {
      setStorageError(`No se pudo leer ${STORAGE_KEY}: ${errorMessage(error)}`);
    } finally {
      setReady(true);
    }
  }, []);

  useEffect(() => {
    function syncStoredConfig(event: StorageEvent) {
      if (event.key !== STORAGE_KEY && event.key !== null) return;

      try {
        if (event.newValue === null) {
          setConfig({
            ...DEFAULT_PLATFORM_CONFIG,
            actorStatuses: {},
          });
        } else {
          setConfig(parseStoredConfig(event.newValue));
        }
        setStorageError(null);
      } catch (error) {
        setStorageError(`No se pudo leer ${STORAGE_KEY}: ${errorMessage(error)}`);
      }
    }

    window.addEventListener("storage", syncStoredConfig);
    return () => window.removeEventListener("storage", syncStoredConfig);
  }, []);

  const updateConfig = useCallback(
    (patch: Partial<PlatformConfig>) => {
      if (!ready) return;

      const next = { ...config, ...patch };
      const validationError = validateConfig(next);
      if (validationError) {
        setStorageError(validationError);
        return;
      }

      try {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
        setConfig(next);
        setStorageError(null);
      } catch (error) {
        setStorageError(`No se pudo guardar ${STORAGE_KEY}: ${errorMessage(error)}`);
      }
    },
    [config, ready],
  );

  // Bloque 4C: the whole platform config (commission, fee tiers, treasury,
  // Pi rate, suspensions) is shared through /api/shared-state when the demo
  // sync key or a Pi session is active; otherwise it stays in this browser.
  const applyRemoteConfig = useCallback((updates: SharedSections) => {
    setConfig((current) => {
      try {
        const next = parseStoredConfig(JSON.stringify({ ...current, ...updates }));
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
        return next;
      } catch (error) {
        console.warn("Shared platform config ignored:", errorMessage(error));
        return current;
      }
    });
  }, []);
  useSharedStateSync("platform_config", ready, { ...config }, applyRemoteConfig);

  const isActorActive = useCallback(
    (actorId: string) => config.actorStatuses[actorId] ?? true,
    [config.actorStatuses],
  );

  const setActorActive = useCallback(
    (actorId: string, active: boolean) => {
      updateConfig({
        actorStatuses: { ...config.actorStatuses, [actorId]: active },
      });
    },
    [config.actorStatuses, updateConfig],
  );

  return (
    <PlatformConfigContext.Provider
      value={{ config, ready, storageError, updateConfig, isActorActive, setActorActive }}
    >
      {children}
    </PlatformConfigContext.Provider>
  );
}

export function usePlatformConfig() {
  const context = useContext(PlatformConfigContext);
  if (context === undefined) {
    throw new Error("usePlatformConfig must be used within a PlatformConfigProvider");
  }
  return context;
}
