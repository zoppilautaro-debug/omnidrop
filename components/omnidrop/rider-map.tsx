"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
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

/**
 * Bloque 1: moves the camera only when the points really change (compared by
 * value, so the 1 s clock of the rider screen no longer recenters it), only
 * while following, and never fights the user: manual navigation stops the
 * following until "Centrar" is tapped. A moving rider is followed with a pan
 * that keeps the user's zoom.
 */
function FocusRoute({
  points,
  follow,
  recenterTick,
  onUserMove,
}: {
  points: LatLngTuple[];
  follow: boolean;
  recenterTick: number;
  onUserMove: () => void;
}) {
  const map = useMap();
  const framed = useRef<string | null>(null);
  const key = points.map((point) => point.join(",")).join(";");

  useEffect(() => {
    // Capture user input before Leaflet consumes it. A programmatic fitBounds
    // also emits zoomstart, so that event cannot distinguish manual zoom.
    const container = map.getContainer();
    const wheel = () => {
      if (map.scrollWheelZoom.enabled()) onUserMove();
    };
    const pinch = (event: TouchEvent) => {
      if (event.touches.length > 1) onUserMove();
    };
    const zoomButton = (event: MouseEvent) => {
      if (event.target instanceof Element && event.target.closest(".leaflet-control-zoom")) onUserMove();
    };
    const keyboard = (event: KeyboardEvent) => {
      if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "+", "=", "-"].includes(event.key)) onUserMove();
    };
    map.on("dragstart boxzoomstart", onUserMove);
    container.addEventListener("wheel", wheel, { capture: true, passive: true });
    container.addEventListener("touchstart", pinch, { capture: true, passive: true });
    container.addEventListener("click", zoomButton, true);
    container.addEventListener("dblclick", onUserMove, true);
    container.addEventListener("keydown", keyboard, true);
    return () => {
      map.off("dragstart boxzoomstart", onUserMove);
      container.removeEventListener("wheel", wheel, true);
      container.removeEventListener("touchstart", pinch, true);
      container.removeEventListener("click", zoomButton, true);
      container.removeEventListener("dblclick", onUserMove, true);
      container.removeEventListener("keydown", keyboard, true);
    };
  }, [map, onUserMove]);

  useEffect(() => {
    framed.current = null;
  }, [recenterTick]);

  useEffect(() => {
    if (!follow) return;
    if (points.length > 1) {
      map.fitBounds(points, { padding: [36, 36], maxZoom: 15 });
    } else if (points.length === 1) {
      if (framed.current === null) map.setView(points[0], 15);
      else map.panTo(points[0]);
    } else {
      map.setView(DEFAULT_CENTER, DEFAULT_ZOOM);
    }
    // Only a single followed point is panned afterwards; anything else frames again.
    framed.current = points.length === 1 ? key : null;
    // points is read through its value key.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, key, follow, recenterTick]);

  return null;
}

export function RiderMap({
  order,
  onLocationChange,
  showOverlay = true,
  simulatedRiderLocation,
  riderStale = false,
  recenterClassName = "right-2 top-2",
  riderLabel,
  scrollWheelZoom = true,
}: {
  order: Order | null;
  onLocationChange?: (coordinates: Coordinates, isLive: boolean) => void;
  showOverlay?: boolean;
  /**
   * Position drawn for the rider while this map's own GPS is not active.
   * Bloque 1: null = no known position, so no rider marker (never the city center).
   */
  simulatedRiderLocation?: Coordinates | null;
  /** Bloque 1: the position is old (no recent signal): drawn in gray. */
  riderStale?: boolean;
  /** Bloque 1: where the "Centrar" button sits inside the map. */
  recenterClassName?: string;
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
  // Live GPS wins; otherwise the given position (Bloque 1: null = none).
  const displayedRiderLocation =
    gpsStatus === "active" || simulatedRiderLocation === undefined
      ? riderLocation
      : simulatedRiderLocation;
  const riderPoint: LatLngTuple | null = displayedRiderLocation
    ? [displayedRiderLocation.latitude, displayedRiderLocation.longitude]
    : null;
  const [follow, setFollow] = useState(true);
  const [recenterTick, setRecenterTick] = useState(0);
  const stopFollowing = useCallback(() => setFollow(false), []);
  // Another order on screen: show it again, even after the user moved the map.
  useEffect(() => setFollow(true), [order?.id]);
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
  const focusPoints = order ? routePoints : riderPoint ? [riderPoint] : [];
  const directions = order
    ? new URLSearchParams({
        api: "1",
        origin: (order.pickedUp ? riderPoint ?? pickupPoint : pickupPoint).join(","),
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
        className="rider-leaflet-map h-full w-full [&_.leaflet-control-zoom_a]:min-h-[44px] [&_.leaflet-control-zoom_a]:min-w-[44px] [&_.leaflet-control-zoom_a]:grid [&_.leaflet-control-zoom_a]:place-items-center"
      >
        <TileLayer
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
          url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
        />
        <FocusRoute
          points={focusPoints}
          follow={follow}
          recenterTick={recenterTick}
          onUserMove={stopFollowing}
        />
        {/* Operating perimeter of the active city and its four zones. */}
        <Circle
          center={DEFAULT_CENTER}
          radius={ACTIVE_CITY.maxRadiusKm * 1000}
          pathOptions={{ color: "#154036", weight: 2, dashArray: "6 8", fillOpacity: 0.03 }}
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
            pathOptions={{ color: "#154036", fillColor: "#ffffff", fillOpacity: 0.9, weight: 2 }}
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
              pathOptions={{ color: "#154036", dashArray: "8 8", weight: 4 }}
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
        {riderPoint && (
          <>
            <CircleMarker
              center={riderPoint}
              radius={7}
              pathOptions={{
                color: "#ffffff",
                fillColor: riderStale
                  ? "#9ca3af"
                  : gpsStatus === "active"
                    ? "#D69E4E"
                    : "#154036",
                fillOpacity: 1,
                weight: 3,
              }}
            />
            <Marker
              position={riderPoint}
              icon={riderIcon}
              opacity={riderStale ? 0.5 : 1}
              title={
                riderLabel ?? (language === "es" ? "Tu ubicación" : "Your location")
              }
            />
          </>
        )}
      </MapContainer>

      {!follow && (
        <button
          type="button"
          onClick={() => {
            setFollow(true);
            setRecenterTick((tick) => tick + 1);
          }}
          className={`absolute z-[1100] min-h-[44px] rounded-full border border-border/70 bg-card/95 px-3 py-1.5 text-xs font-bold text-pi-violet-900 shadow-lg backdrop-blur ${recenterClassName}`}
        >
          {language === "es" ? "◎ Centrar" : "◎ Center"}
        </button>
      )}

      {showOverlay && (
      <div className="pointer-events-none absolute left-16 right-3 top-[4.75rem] z-[1100] mx-auto max-w-md rounded-2xl border border-border/70 bg-card/95 p-3 shadow-lg backdrop-blur">
        <div className="flex flex-col gap-2">
          <div className="min-w-0">
            <p className="text-xs font-semibold text-[#154036]">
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
              className={`pointer-events-auto min-h-[44px] px-2.5 text-[11px] ${
                gpsEnabled
                  ? "bg-[#154036] text-white hover:bg-[#0D2B24]"
                  : "border-[#154036]/30 text-[#154036]"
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
              className="pointer-events-auto inline-flex min-h-[44px] shrink-0 items-center rounded-lg px-2 py-1.5 text-xs font-semibold text-[#154036] hover:bg-[#E8F2EF]"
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
