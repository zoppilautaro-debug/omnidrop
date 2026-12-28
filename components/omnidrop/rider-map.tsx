"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import L, { type LatLngTuple } from "leaflet";
import {
  AttributionControl,
  Circle,
  CircleMarker,
  MapContainer,
  Marker,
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
import { orderText } from "@/lib/omnidrop/saved-notes";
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

/** Lucide's "store" and "house", as in the rest of the app: an emoji looks different on each phone. */
const placePin = (className: string, paths: string[]) =>
  L.divIcon({
    className: `rider-map-div-icon ${className}`,
    html: `<span aria-hidden="true"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${paths.map((d) => `<path d="${d}"/>`).join("")}</svg></span>`,
    iconSize: [38, 38],
    iconAnchor: [19, 19],
  });
const storeIcon = placePin("rider-map-store", [
  "m2 7 4.41-4.41A2 2 0 0 1 7.83 2h8.34a2 2 0 0 1 1.42.59L22 7",
  "M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8",
  "M15 22v-4a2 2 0 0 0-2-2h-2a2 2 0 0 0-2 2v4",
  "M2 7h20",
  "M22 7v3a2 2 0 0 1-2 2a2.7 2.7 0 0 1-1.59-.63.7.7 0 0 0-.82 0A2.7 2.7 0 0 1 16 12a2.7 2.7 0 0 1-1.59-.63.7.7 0 0 0-.82 0A2.7 2.7 0 0 1 12 12a2.7 2.7 0 0 1-1.59-.63.7.7 0 0 0-.82 0A2.7 2.7 0 0 1 8 12a2.7 2.7 0 0 1-1.59-.63.7.7 0 0 0-.82 0A2.7 2.7 0 0 1 4 12a2 2 0 0 1-2-2V7",
]);
const customerIcon = placePin("rider-map-home", [
  "M15 21v-8a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v8",
  "M3 10a2 2 0 0 1 .709-1.528l7-5.999a2 2 0 0 1 2.582 0l7 5.999A2 2 0 0 1 21 10v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z",
]);

/** The rider: a red dot with a pulsing halo; gray and still when the position is old. */
const riderDot = (className: string) =>
  L.divIcon({ className, html: '<span aria-hidden="true"></span>', iconSize: [22, 22], iconAnchor: [11, 11] });
const riderIcon = riderDot("rider-dot");
const riderStaleIcon = riderDot("rider-dot rider-dot-stale");

/** An order not taken yet comes with its points rounded to 2 decimals: up to about 700 m away. */
const APPROXIMATE_RADIUS_M = 700;
/** Customer's tracking: the note on top of the map, over the pins. */
const TRACKING_TOP_PX = 64;
/** The rider's screen: buttons over the map, and a panel of up to 58% of its height. */
const TOP_COVER_PX = 72;
const LEFT_COVER_PX = 84;
const PANEL_COVER = 0.58;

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
  covered,
  trackingCoverPx,
  onUserMove,
}: {
  points: LatLngTuple[];
  follow: boolean;
  covered: boolean;
  trackingCoverPx?: number;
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
      // Every point in the part of the map that nothing covers.
      const tracking = trackingCoverPx !== undefined;
      map.fitBounds(points, {
        paddingTopLeft: tracking ? [36, TRACKING_TOP_PX] : covered ? [LEFT_COVER_PX, TOP_COVER_PX] : [36, 36],
        paddingBottomRight: [36, tracking ? trackingCoverPx + 28 : covered ? map.getSize().y * PANEL_COVER + 20 : 36],
        maxZoom: 15,
      });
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
  approximate = false,
  onLocationChange,
  showOverlay = true,
  simulatedRiderLocation,
  riderStale = false,
  recenterClassName = "right-2 top-2",
  riderLabel,
  trackingCoverPx,
}: {
  order: Order | null;
  /** The customer's point is only a zone until the order is taken. */
  approximate?: boolean;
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
  /**
   * The customer's tracking: only the store, the door and the rider are drawn,
   * and all three stay in view over a card that covers this much of the bottom.
   */
  trackingCoverPx?: number;
}) {
  const tracking = trackingCoverPx !== undefined;
  const { t } = useTranslation();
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
  const pickupAddress = orderText(order?.pickupAddress, t) || store?.address || t("ui.riderMap.pickupPoint");
  const deliveryAddress = orderText(order?.address, t);
  const storeName = order?.isCourier
    ? t("ui.riderMap.expressErrand")
    : store?.name ?? (t("ui.riderMap.store"));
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
  const resumeTimer = useRef<number | undefined>(undefined);
  const stopFollowing = useCallback(() => {
    setFollow(false);
    if (showOverlay) return;
    window.clearTimeout(resumeTimer.current);
    resumeTimer.current = window.setTimeout(() => {
      setFollow(true);
      setRecenterTick((tick) => tick + 1);
    }, 20_000);
  }, [showOverlay]);
  useEffect(() => () => window.clearTimeout(resumeTimer.current), []);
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
  const focusPoints = order
    ? tracking && riderPoint ? [...routePoints, riderPoint] : routePoints
    : riderPoint ? [riderPoint] : [];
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
    <div
      dir="ltr"
      className={`absolute inset-0 bg-secondary/30 ${tracking ? "rider-tracking-map" : ""}`}
      style={tracking ? ({ "--map-cover": `${trackingCoverPx}px` } as CSSProperties) : undefined}
    >
      <MapContainer
        center={DEFAULT_CENTER}
        zoom={DEFAULT_ZOOM}
        zoomControl={!tracking}
        attributionControl={false}
        className="rider-leaflet-map h-full w-full [&_.leaflet-control-zoom_a]:min-h-[44px] [&_.leaflet-control-zoom_a]:min-w-[44px] [&_.leaflet-control-zoom_a]:grid [&_.leaflet-control-zoom_a]:place-items-center"
      >
        {/* The credit OpenStreetMap asks for. Its link opens apart: a stray tap does not leave the app. */}
        <AttributionControl prefix={false} />
        <TileLayer
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a> contributors'
          url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
        />
        <FocusRoute
          points={focusPoints}
          follow={follow}
          recenterTick={recenterTick}
          covered={!showOverlay}
          trackingCoverPx={trackingCoverPx}
          onUserMove={stopFollowing}
        />
        {/* Operating perimeter of the active city and its four zones. */}
        {!tracking && (
          <Circle
            center={DEFAULT_CENTER}
            radius={ACTIVE_CITY.maxRadiusKm * 1000}
            pathOptions={{ color: "#154036", weight: 2, dashArray: "6 8", fillOpacity: 0.03 }}
          >
            <Tooltip>
              {t("ui.riderMap.value1CoverageValue2Km", { value1: ACTIVE_CITY.name, value2: ACTIVE_CITY.maxRadiusKm })}
            </Tooltip>
          </Circle>
        )}
        {!tracking && ACTIVE_CITY.zones.map((zone) => (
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
          // Leaflet reads the title only once: another place, another pin.
          <Marker key={storeName} position={pickupPoint} icon={storeIcon} title={storeName}>
            <Popup>
              <strong>{storeName}</strong>
              <br />
              {pickupAddress}
            </Popup>
          </Marker>
        )}
        {order && (
          <>
            {approximate && (
              <Circle
                center={deliveryPoint}
                radius={APPROXIMATE_RADIUS_M}
                interactive={false}
                pathOptions={{ color: "#154036", weight: 2, fillOpacity: 0.12 }}
              />
            )}
            <Marker
              key={deliveryAddress}
              position={deliveryPoint}
              icon={customerIcon}
              title={deliveryAddress}
            >
              <Popup>
                <strong>{t("rider.deliveryAddress")}</strong>
                <br />
                {deliveryAddress}
              </Popup>
            </Marker>
          </>
        )}
        {riderPoint && (
          <Marker
            position={riderPoint}
            icon={riderStale ? riderStaleIcon : riderIcon}
            zIndexOffset={1000}
            title={riderLabel ?? t("ui.riderMap.yourLocation")}
          />
        )}
      </MapContainer>

      {(showOverlay || tracking) && !follow && (
        <button
          type="button"
          onClick={() => {
            setFollow(true);
            setRecenterTick((tick) => tick + 1);
          }}
          className={`absolute z-[1100] min-h-[44px] rounded-full border border-border/70 bg-card/95 px-3 py-1.5 text-xs font-bold text-pi-violet-900 shadow-lg backdrop-blur ${recenterClassName}`}
        >
          {t("ui.riderMap.center")}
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
                {order.isCourier && `${t("ui.riderMap.from")}: `}
                {order.pickedUp ? deliveryAddress : pickupAddress}
              </p>
            )}
            {order?.isCourier && (
              <p className="truncate text-xs text-muted-foreground">
                {t("ui.riderMap.to")}: {deliveryAddress}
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
                ? t("ui.riderMap.disableGPS")
                : t("ui.riderMap.enableGPS")}
            </Button>
            <span className="text-[10px] text-muted-foreground">
              {gpsStatus === "active"
                ? t("ui.riderMap.gpsActive")
                : gpsStatus === "fallback"
                  ? t("ui.riderMap.demoLocationValue1", { value1: ACTIVE_CITY.name })
                  : t("ui.riderMap.gpsOff")}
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
