"use client";

import { useEffect, useMemo } from "react";
import L, { type LatLngTuple } from "leaflet";
import { MapContainer, Marker, Polyline, Popup, TileLayer, useMap } from "react-leaflet";
import { getDemoDeliveryCoordinates, getStore, type Order } from "@/lib/omnidrop/data";
import { useTranslation } from "@/lib/i18n";

const DEFAULT_CENTER: LatLngTuple = [40.75, -73.98];

const storeIcon = L.divIcon({
  className: "rider-map-div-icon",
  html: '<span aria-hidden="true">🏪</span>',
  iconSize: [38, 38],
  iconAnchor: [19, 19],
});

const customerIcon = L.divIcon({
  className: "rider-map-div-icon",
  html: '<span aria-hidden="true">🏠</span>',
  iconSize: [38, 38],
  iconAnchor: [19, 19],
});

function FocusRoute({ points }: { points: LatLngTuple[] }) {
  const map = useMap();

  useEffect(() => {
    if (points.length > 1) {
      map.fitBounds(points, { padding: [36, 36], maxZoom: 15 });
    } else {
      map.setView(points[0] ?? DEFAULT_CENTER, points.length ? 15 : 12);
    }
  }, [map, points]);

  return null;
}

export function RiderMap({
  order,
}: {
  order: Order | null;
}) {
  const { t } = useTranslation();
  const store = order ? getStore(order.storeId) : undefined;
  const pickup = order?.pickupCoordinates ?? store?.coordinates ?? {
    latitude: DEFAULT_CENTER[0],
    longitude: DEFAULT_CENTER[1],
  };
  const delivery =
    order?.deliveryCoordinates ??
    getDemoDeliveryCoordinates(Number(order?.id.replace("OD-", "")) || 0);
  const pickupPoint: LatLngTuple = [pickup.latitude, pickup.longitude];
  const deliveryPoint: LatLngTuple = [delivery.latitude, delivery.longitude];
  const routePoints = useMemo<LatLngTuple[]>(
    () =>
      order
        ? order.pickedUp
          ? [pickupPoint, deliveryPoint]
          : [pickupPoint]
        : [],
    [
      order?.id,
      order?.pickedUp,
      pickupPoint[0],
      pickupPoint[1],
      deliveryPoint[0],
      deliveryPoint[1],
    ],
  );
  const directions = order
    ? new URLSearchParams({
        api: "1",
        ...(order.pickedUp ? { origin: pickupPoint.join(",") } : {}),
        destination: (order.pickedUp ? deliveryPoint : pickupPoint).join(","),
        travelmode: "bicycling",
      })
    : null;
  const routeUrl = directions
    ? `https://www.google.com/maps/dir/?${directions.toString()}`
    : undefined;

  return (
    <div className="absolute inset-0 bg-secondary/30">
      <MapContainer
        center={DEFAULT_CENTER}
        zoom={12}
        scrollWheelZoom
        className="rider-leaflet-map h-full w-full"
      >
        <TileLayer
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
          url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
        />
        <FocusRoute points={routePoints} />
        {order && (
          <Marker position={pickupPoint} icon={storeIcon} title={store?.name}>
            <Popup>
              <strong>{store?.name}</strong>
              <br />
              {store?.address}
            </Popup>
          </Marker>
        )}
        {order?.pickedUp && (
          <>
            <Polyline
              positions={routePoints}
              pathOptions={{ color: "#0f766e", dashArray: "8 8", weight: 4 }}
            />
            <Marker position={deliveryPoint} icon={customerIcon} title={order.address}>
              <Popup>
                <strong>{t("rider.deliveryAddress")}</strong>
                <br />
                {order.address}
              </Popup>
            </Marker>
          </>
        )}
      </MapContainer>

      <div className="pointer-events-none absolute left-14 right-3 top-[4.75rem] z-[1100] mx-auto max-w-md rounded-xl border border-border/70 bg-card/95 p-3 shadow-lg backdrop-blur">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <p className="text-xs font-semibold">
              {order
                ? t(
                    order.pickedUp
                      ? "rider.mapDeliveryStage"
                      : "rider.mapPickupStage",
                  )
                : t("rider.mapNoOrder")}
            </p>
            {order && (
              <p className="truncate text-xs text-muted-foreground">
                {order.pickedUp ? order.address : store?.address}
              </p>
            )}
          </div>
          {routeUrl && (
            <a
              href={routeUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="pointer-events-auto shrink-0 rounded-lg px-2 py-1.5 text-xs font-medium text-primary hover:bg-secondary"
            >
              {t("rider.gpsRoute")}
            </a>
          )}
        </div>
      </div>
    </div>
  );
}
