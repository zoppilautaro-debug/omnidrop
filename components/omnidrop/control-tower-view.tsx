"use client";

import { useMemo, useState } from "react";
import {
  Activity,
  BadgePercent,
  Bike,
  Building2,
  CircleDollarSign,
  Pause,
  Play,
  Search,
  ShieldCheck,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { OrderCard } from "@/components/omnidrop/order-card";
import { OrderSettlement } from "@/components/omnidrop/order-settlement";
import { DEMO_RIDERS, formatPi, STORES } from "@/lib/omnidrop/data";
import { useOmnidrop } from "@/lib/omnidrop/store";
import { calculateOrderFinancials } from "@/lib/omnidrop/financials";
import { usePlatformConfig } from "@/contexts/platform-config-context";
import { useRiderOperations } from "@/contexts/rider-operations-context";
import { useTranslation } from "@/lib/i18n";
import { useMerchantOperations } from "@/contexts/merchant-operations-context";

function MetricCard({
  label,
  value,
  referenceValue,
  Icon,
}: {
  label: string;
  value: number;
  referenceValue: number;
  Icon: typeof Activity;
}) {
  return (
    <article className="rounded-2xl border border-border bg-card p-4 shadow-sm">
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-medium text-muted-foreground">{label}</p>
        <Icon className="size-4 text-primary" aria-hidden="true" />
      </div>
      <p className="mt-2 text-xl font-bold tabular-nums">π {formatPi(value)}</p>
      <p className="mt-1 text-xs text-muted-foreground">
        Ref. {formatPi(referenceValue)}
      </p>
    </article>
  );
}

export function ControlTowerView() {
  const { orders } = useOmnidrop();
  const { products, getStoreDetails } = useMerchantOperations();
  const { incidents, riderProfiles } = useRiderOperations();
  const { language, t } = useTranslation();
  const {
    config,
    ready,
    storageError,
    updateConfig,
    isActorActive,
    setActorActive,
  } = usePlatformConfig();
  const [query, setQuery] = useState("");

  const totals = useMemo(
    () =>
      orders.reduce(
        (sum, order) => {
          const row = calculateOrderFinancials(order, config, products);
          sum.gmv += row.productSubtotal;
          sum.commission += row.platformCommissionPi;
          sum.merchants += row.merchantNetPi;
          const performanceBonus = order.riderPerformanceBonusPi ?? 0;
          sum.riders += row.riderFeePi + performanceBonus;
          sum.riderBonuses += performanceBonus;
          return sum;
        },
        { gmv: 0, commission: 0, merchants: 0, riders: 0, riderBonuses: 0 },
      ),
    [orders, config, products],
  );

  const filteredOrders = orders.filter((order) => {
    const storeName = getStoreDetails(order.storeId)?.name ?? "";
    const haystack = `${order.id} ${order.customer} ${storeName} ${order.status}`;
    return haystack.toLowerCase().includes(query.trim().toLowerCase());
  });

  function updateNumber(
    field:
      | "platformCommissionPercent"
      | "riderBaseFeePi"
      | "riderBonusPerKmPi"
      | "piExchangeRate",
    rawValue: string,
  ) {
    if (rawValue.trim() === "") return;
    const value = Number(rawValue);
    if (Number.isFinite(value)) updateConfig({ [field]: value });
  }

  const actors = [
    ...STORES.flatMap((baseStore) => {
      const store = getStoreDetails(baseStore.id);
      return store ? [{
      id: store.id,
      name: store.name,
      type: "Comercio" as const,
      Icon: Building2,
      }] : [];
    }),
    ...DEMO_RIDERS.map((rider) => ({
      id: rider.id,
      name: rider.name,
      type: "Repartidor" as const,
      Icon: Bike,
    })),
  ];

  return (
    <div className="mx-auto flex w-full max-w-md flex-col gap-5">
      <header className="flex items-start justify-between gap-3">
        <div>
          <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-primary">
            <ShieldCheck className="size-4" aria-hidden="true" />
            Torre de Control
          </p>
          <h2 className="mt-1 text-2xl font-bold">Super Admin</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Finanzas, actores y auditoría de pedidos.
          </p>
        </div>
        <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-secondary px-2.5 py-1 text-xs font-medium">
          <Activity className="size-3.5 text-primary" aria-hidden="true" />
          Vista previa
        </span>
      </header>

      {storageError && (
        <p role="alert" className="rounded-xl border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">
          {storageError}
        </p>
      )}

      <section aria-labelledby="admin-income" className="flex flex-col gap-3">
        <div>
          <h3 id="admin-income" className="text-base font-bold">
            Ingresos en tiempo real
          </h3>
          <p className="text-xs text-muted-foreground">
            Actualizado al cambiar pedidos o parámetros de plataforma.
          </p>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <MetricCard
            label="GMV (productos)"
            value={totals.gmv}
            referenceValue={totals.gmv * config.piExchangeRate}
            Icon={CircleDollarSign}
          />
          <MetricCard
            label="Comisiones netas OmniDrop"
            value={totals.commission}
            referenceValue={totals.commission * config.piExchangeRate}
            Icon={BadgePercent}
          />
          <MetricCard
            label="Total a comercios"
            value={totals.merchants}
            referenceValue={totals.merchants * config.piExchangeRate}
            Icon={Building2}
          />
          <MetricCard
            label="Total a repartidores (incluye bonos)"
            value={totals.riders}
            referenceValue={totals.riders * config.piExchangeRate}
            Icon={Bike}
          />
          <MetricCard
            label={t("admin.riderPerformanceBonuses")}
            value={totals.riderBonuses}
            referenceValue={totals.riderBonuses * config.piExchangeRate}
            Icon={Activity}
          />
        </div>
        <p className="text-right text-xs text-muted-foreground">
          Tasa Pi: 1 Pi = {formatPi(config.piExchangeRate)} unidades de referencia
        </p>
      </section>

      <section aria-labelledby="admin-config" className="rounded-2xl border border-border bg-card p-4 shadow-sm">
        <div className="mb-4">
          <h3 id="admin-config" className="text-base font-bold">
            Motor dinámico de comisiones
          </h3>
          <p className="text-xs text-muted-foreground">
            Los cambios se guardan en este navegador y recalculan los importes al instante.
          </p>
        </div>
        <div className="flex flex-col gap-5">
          <label className="flex flex-col gap-2">
            <span className="flex items-center justify-between text-sm font-medium">
              <span>Comisión Plataforma OmniDrop</span>
              <span className="tabular-nums">{config.platformCommissionPercent}%</span>
            </span>
            <input
              type="range"
              min="0"
              max="100"
              step="0.5"
              value={config.platformCommissionPercent}
              disabled={!ready}
              onChange={(event) =>
                updateNumber("platformCommissionPercent", event.target.value)
              }
              className="w-full accent-primary"
              aria-label="Comisión Plataforma OmniDrop"
            />
          </label>

          <label className="flex items-center justify-between gap-3 text-sm font-medium">
            <span>Tarifa Base del Repartidor (Pi)</span>
            <input
              type="number"
              min="0"
              step="0.1"
              value={config.riderBaseFeePi}
              disabled={!ready}
              onChange={(event) => updateNumber("riderBaseFeePi", event.target.value)}
              className="w-24 rounded-lg border border-border bg-background px-2 py-1.5 text-right tabular-nums"
            />
          </label>

          <label className="flex items-center justify-between gap-3 text-sm font-medium">
            <span>Bono por Km (Pi)</span>
            <input
              type="number"
              min="0"
              step="0.1"
              value={config.riderBonusPerKmPi}
              disabled={!ready}
              onChange={(event) => updateNumber("riderBonusPerKmPi", event.target.value)}
              className="w-24 rounded-lg border border-border bg-background px-2 py-1.5 text-right tabular-nums"
            />
          </label>

          <label className="flex items-center justify-between gap-3 text-sm font-medium">
            <span>Tasa de cambio Pi (unidades de referencia)</span>
            <input
              type="number"
              min="0.000001"
              step="0.01"
              value={config.piExchangeRate}
              disabled={!ready}
              onChange={(event) => updateNumber("piExchangeRate", event.target.value)}
              className="w-24 rounded-lg border border-border bg-background px-2 py-1.5 text-right tabular-nums"
            />
          </label>
        </div>
      </section>

      <section aria-labelledby="admin-actors" className="flex flex-col gap-3">
        <div>
          <h3 id="admin-actors" className="text-base font-bold">
            Gestión de comercios y repartidores
          </h3>
          <p className="text-xs text-muted-foreground">
            Pausar un comercio impide nuevos pedidos; pausar todos los repartidores impide reclamar entregas.
          </p>
        </div>
        <ul className="flex flex-col gap-2">
          {actors.map(({ id, name, type, Icon }) => {
            const active = isActorActive(id);
            const riderProfile = riderProfiles[id];
            const riderVerified = Boolean(
              riderProfile &&
                riderProfile.agreementAcceptedAt !== null &&
                riderProfile.insurancePolicyNumber.trim(),
            );
            return (
              <li
                key={id}
                className="flex items-center gap-3 rounded-xl border border-border bg-card p-3"
              >
                <Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-semibold">{name}</span>
                  <span className="text-xs text-muted-foreground">{type}</span>
                  {type === "Repartidor" && (
                    <span className="mt-1 block text-xs text-muted-foreground">
                      {riderProfile && (
                        <>
                          {t("admin.riderVehicle")}:{" "}
                          {t(`rider.vehicles.${riderProfile.vehicle}`)}
                          {" · "}
                        </>
                      )}
                      {t(
                        riderVerified
                          ? "admin.riderAgreementVerified"
                          : "admin.riderAgreementPending",
                      )}
                    </span>
                  )}
                </span>
                <span className={active ? "text-xs text-primary" : "text-xs text-muted-foreground"}>
                  {active ? "Activo" : "Pausado"}
                </span>
                <Button
                  type="button"
                  variant={active ? "outline" : "default"}
                  size="sm"
                  disabled={!ready}
                  onClick={() => setActorActive(id, !active)}
                  aria-label={`${active ? "Pausar" : "Activar"} ${name}`}
                >
                  {active ? (
                    <Pause className="size-4" aria-hidden="true" />
                  ) : (
                    <Play className="size-4" aria-hidden="true" />
                  )}
                  <span className="sr-only">{active ? "Pausar" : "Activar"}</span>
                </Button>
              </li>
            );
          })}
        </ul>
      </section>

      <section aria-labelledby="admin-rider-audit" className="flex flex-col gap-3">
        <div>
          <h3 id="admin-rider-audit" className="text-base font-bold">
            {t("admin.riderAuditTitle")}
          </h3>
          <p className="text-xs text-muted-foreground">
            {t("admin.riderAuditDescription")}
          </p>
        </div>
        {incidents.length === 0 ? (
          <p className="rounded-xl border border-dashed border-border p-4 text-center text-sm text-muted-foreground">
            {t("admin.noRiderIncidents")}
          </p>
        ) : (
          <ul className="flex flex-col gap-2">
            {incidents.map((incident) => (
              <li
                key={incident.id}
                className="rounded-xl border border-border bg-card p-3 text-sm"
              >
                <p className="font-semibold">
                  {incident.type === "merchant_help"
                    ? t("admin.merchantHelp")
                    : t(`rider.incident${incident.type === "store_problem" ? "StoreProblem" : incident.type === "safety" ? "Safety" : "Cancellation"}`)}
                </p>
                {incident.storeId && (
                  <p className="text-xs text-muted-foreground">
                    {t("admin.incidentStore").replace(
                      "{store}",
                      getStoreDetails(incident.storeId)?.name ?? incident.storeId,
                    )}
                  </p>
                )}
                <p className="text-xs text-muted-foreground">
                  {incident.orderId
                    ? t("admin.incidentOrder").replace("{id}", incident.orderId)
                    : t("rider.noIncidentOrder")}
                  {" · "}
                  {new Date(incident.createdAt).toLocaleString(
                    language === "es" ? "es-AR" : "en-US",
                  )}
                </p>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="admin-audit" className="flex flex-col gap-3">
        <div>
          <h3 id="admin-audit" className="text-base font-bold">
            Auditoría de pedidos
          </h3>
          <p className="text-xs text-muted-foreground">
            Desglose de producto, comisión, pago a comercio y tarifa de reparto.
          </p>
        </div>
        <label className="relative block">
          <Search
            className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
            aria-hidden="true"
          />
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Buscar ID, cliente, comercio o estado"
            className="w-full rounded-xl border border-border bg-card py-2.5 pl-9 pr-3 text-sm"
          />
        </label>
        {filteredOrders.length === 0 ? (
          <p className="rounded-xl border border-dashed border-border p-4 text-center text-sm text-muted-foreground">
            No se encontraron pedidos.
          </p>
        ) : (
          <ul className="flex flex-col gap-3">
            {filteredOrders.map((order) => (
              <li key={order.id}>
                <OrderCard
                  order={order}
                  footer={<OrderSettlement order={order} role="admin" />}
                />
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
