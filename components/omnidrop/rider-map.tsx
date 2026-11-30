"use client";

import { useEffect, useMemo, useState } from "react";
import L, { type LatLngTuple } from "leaflet";
import {
  Circle,
  CircleMarker,
  MapContainer,
  Marker,
  Polyline,
  Popup,
  TileLayer,
  Tooltip,
  useMap,
} from "react-leaflet";
import {
  getDemoDeliveryCoordinates,
  getStore,
  type Coordinates,
  type Order,
} from "@/lib/omnidrop/data";
import { useTranslation } from "@/lib/i18n";
import { ACTIVE_CITY } from "@/lib/omnidrop/cities";
import { Button } from "@/components/ui/button";

// Active city center (lib/omnidrop/cities.ts).
const DEFAULT_CENTER: LatLngTuple = [ACTIVE_CITY.center.latitude, ACTIVE_CITY.center.longitude];
/** Wider view for big cities so the coverage perimeter fits. */
const DEFAULT_ZOOM = ACTIVE_CITY.maxRadiusKm > 12 ? 11 : 12;
const DEFAULT_COORDINATES: Coordinates = {
  latitude: DEFAULT_CENTER[0],
  longitude: DEFAULT_CENTER[1],
};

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

const riderIcon = L.divIcon({
  className: "rider-map-div-icon",
  html: '<span aria-hidden="true">🚴</span>',
  iconSize: [38, 38],
  iconAnchor: [19, 19],
});

function FocusRoute({ points }: { points: LatLngTuple[] }) {
  const map = useMap();

  useEffect(() => {
    if (points.length > 1) {
      map.fitBounds(points, { padding: [36, 36], maxZoom: 15 });
    } else {
      map.setView(points[0] ?? DEFAULT_CENTER, points.length ? 15 : DEFAULT_ZOOM);
    }
  }, [map, points]);

  return null;
}

export function RiderMap({
  order,
  onLocationChange,
  showOverlay = true,
  simulatedRiderLocation,
  riderLabel,
  scrollWheelZoom = true,
}: {
  order: Order | null;
  onLocationChange?: (coordinates: Coordinates, isLive: boolean) => void;
  showOverlay?: boolean;
  /** Demo position drawn for the rider while live GPS is not active. */
  simulatedRiderLocation?: Coordinates;
  riderLabel?: string;
  scrollWheelZoom?: boolean;
}) {
  const { language, t } = useTranslation();
  const [gpsEnabled, setGpsEnabled] = useState(false);
  const [gpsStatus, setGpsStatus] = useState<"idle" | "active" | "fallback">("idle");
  const [riderLocation, setRiderLocation] = useState<Coordinates>(DEFAULT_COORDINATES);
  const store = order ? getStore(order.storeId) : undefined;
  const pickup = order?.pickupCoordinates ?? store?.coordinates ?? {
    latitude: DEFAULT_CENTER[0],
    longitude: DEFAULT_CENTER[1],
  };
  const delivery =
    order?.deliveryCoordinates ??
    getDemoDeliveryCoordinates(Number(order?.id.replace("OD-", "")) || 0);
  const pickupAddress = order?.pickupAddress ?? store?.address ??
    (language === "es" ? "Punto de retiro" : "Pickup point");
  const storeName = order?.isCourier
    ? language === "es"
      ? "Mandado Express"
      : "Express Errand"
    : store?.name ?? (language === "es" ? "Comercio" : "Store");
  const pickupPoint: LatLngTuple = [pickup.latitude, pickup.longitude];
  const deliveryPoint: LatLngTuple = [delivery.latitude, delivery.longitude];
  // Live GPS wins; otherwise the demo position, if one was given.
  const displayedRiderLocation =
    gpsStatus === "active"
      ? riderLocation
      : simulatedRiderLocation ?? riderLocation;
  const riderPoint: LatLngTuple = [
    displayedRiderLocation.latitude,
    displayedRiderLocation.longitude,
  ];
  const routePoints = useMemo<LatLngTuple[]>(
    () => [pickupPoint, deliveryPoint],
    [
      order?.id,
      pickupPoint[0],
      pickupPoint[1],
      deliveryPoint[0],
      deliveryPoint[1],
    ],
  );
  const focusPoints = order ? routePoints : [riderPoint];
  const directions = order
    ? new URLSearchParams({
        api: "1",
        origin: (order.pickedUp ? riderPoint : pickupPoint).join(","),
        destination: (order.pickedUp ? deliveryPoint : pickupPoint).join(","),
        travelmode: "bicycling",
      })
    : null;
  const routeUrl = directions
    ? `https://www.google.com/maps/dir/?${directions.toString()}`
    : undefined;

  useEffect(() => {
    if (!gpsEnabled) {
      setGpsStatus("idle");
      setRiderLocation(DEFAULT_COORDINATES);
      onLocationChange?.(DEFAULT_COORDINATES, false);
      return;
    }

    if (!navigator.geolocation) {
      setGpsStatus("fallback");
      setRiderLocation(DEFAULT_COORDINATES);
      onLocationChange?.(DEFAULT_COORDINATES, false);
      return;
    }

    let watchId: number;
    try {
      watchId = navigator.geolocation.watchPosition(
        (position) => {
          const coordinates = {
            latitude: position.coords.latitude,
            longitude: position.coords.longitude,
          };
          setRiderLocation(coordinates);
          setGpsStatus("active");
          onLocationChange?.(coordinates, true);
        },
        () => {
          setRiderLocation(DEFAULT_COORDINATES);
          setGpsStatus("fallback");
          onLocationChange?.(DEFAULT_COORDINATES, false);
        },
        { enableHighAccuracy: true, maximumAge: 5_000, timeout: 12_000 },
      );
    } catch (error) {
      console.warn("Could not activate device geolocation; using the demo location of the active city.", error);
      setRiderLocation(DEFAULT_COORDINATES);
      setGpsStatus("fallback");
      onLocationChange?.(DEFAULT_COORDINATES, false);
      return;
    }

    return () => navigator.geolocation.clearWatch(watchId);
  }, [gpsEnabled, onLocationChange]);

  return (
    <div className="absolute inset-0 bg-secondary/30">
      <MapContainer
        center={DEFAULT_CENTER}
        zoom={DEFAULT_ZOOM}
        scrollWheelZoom={scrollWheelZoom}
        className="rider-leaflet-map h-full w-full"
      >
        <TileLayer
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
          url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
        />
        <FocusRoute points={focusPoints} />
        {/* Operating perimeter of the active city and its four zones. */}
        <Circle
          center={DEFAULT_CENTER}
          radius={ACTIVE_CITY.maxRadiusKm * 1000}
          pathOptions={{ color: "#593B8B", weight: 2, dashArray: "6 8", fillOpacity: 0.03 }}
        >
          <Tooltip>
            {language === "es"
              ? `Cobertura ${ACTIVE_CITY.name}: ${ACTIVE_CITY.maxRadiusKm} km`
              : `${ACTIVE_CITY.name} coverage: ${ACTIVE_CITY.maxRadiusKm} km`}
          </Tooltip>
        </Circle>
        {ACTIVE_CITY.zones.map((zone) => (
          <CircleMarker
            key={zone.name}
            center={[zone.center.latitude, zone.center.longitude]}
            radius={5}
            pathOptions={{ color: "#593B8B", fillColor: "#ffffff", fillOpacity: 0.9, weight: 2 }}
          >
            <Tooltip>{zone.name}</Tooltip>
          </CircleMarker>
        ))}
        {order && (
          <Marker position={pickupPoint} icon={storeIcon} title={storeName}>
            <Popup>
              <strong>{storeName}</strong>
              <br />
              {pickupAddress}
            </Popup>
          </Marker>
        )}
        {order && (
          <>
            <Polyline
              positions={routePoints}
              pathOptions={{ color: "#593B8B", dashArray: "8 8", weight: 4 }}
            />
            <Marker
              position={deliveryPoint}
              icon={customerIcon}
              title={order.address}
            >
              <Popup>
                <strong>{t("rider.deliveryAddress")}</strong>
                <br />
                {order.address}
              </Popup>
            </Marker>
          </>
        )}
        <CircleMarker
          center={riderPoint}
          radius={7}
          pathOptions={{
            color: "#ffffff",
            fillColor: gpsStatus === "active" ? "#FBB44A" : "#593B8B",
            fillOpacity: 1,
            weight: 3,
          }}
        />
        <Marker
          position={riderPoint}
          icon={riderIcon}
          title={
            riderLabel ?? (language === "es" ? "Tu ubicación" : "Your location")
          }
        />
      </MapContainer>

      {showOverlay && (
      <div className="pointer-events-none absolute left-14 right-3 top-[4.75rem] z-[1100] mx-auto max-w-md rounded-2xl border border-border/70 bg-card/95 p-3 shadow-lg backdrop-blur">
        <div className="flex flex-col gap-2">
          <div className="min-w-0">
            <p className="text-xs font-semibold text-[#593B8B]">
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
                {order.isCourier && `${language === "es" ? "Origen" : "From"}: `}
                {order.pickedUp ? order.address : pickupAddress}
              </p>
            )}
            {order?.isCourier && (
              <p className="truncate text-xs text-muted-foreground">
                {language === "es" ? "Destino" : "To"}: {order.address}
              </p>
            )}
          </div>
          <div className="flex items-center justify-between gap-2">
            <Button
              type="button"
              size="sm"
              variant={gpsEnabled ? "default" : "outline"}
              className={`pointer-events-auto h-8 px-2.5 text-[11px] ${
                gpsEnabled
                  ? "bg-[#593B8B] text-white hover:bg-[#4b3075]"
                  : "border-[#593B8B]/30 text-[#593B8B]"
              }`}
              onClick={() => setGpsEnabled((enabled) => !enabled)}
            >
              {gpsEnabled
                ? language === "es"
                  ? "Desactivar GPS"
                  : "Disable GPS"
                : language === "es"
                  ? "Activar GPS"
                  : "Enable GPS"}
            </Button>
            <span className="text-[10px] text-muted-foreground">
              {gpsStatus === "active"
                ? language === "es"
                  ? "GPS activo"
                  : "GPS active"
                : gpsStatus === "fallback"
                  ? language === "es"
                    ? `Ubicación demo · ${ACTIVE_CITY.name}`
                    : `Demo location · ${ACTIVE_CITY.name}`
                  : language === "es"
                    ? "GPS desactivado"
                    : "GPS off"}
            </span>
          </div>
          {routeUrl && (
            <a
              href={routeUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="pointer-events-auto shrink-0 rounded-lg px-2 py-1.5 text-xs font-semibold text-[#593B8B] hover:bg-[#F3EFF8]"
            >
              {t("rider.gpsRoute")}
            </a>
          )}
        </div>
      </div>
      )}
    </div>
  );
}
