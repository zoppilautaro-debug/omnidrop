"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { Map as LeafletMap } from "leaflet";
import { AttributionControl, Circle, MapContainer, TileLayer } from "react-leaflet";
import { LocateFixed, MapPin, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { usePiAuth } from "@/contexts/pi-auth-context";
import { SYNC_TOKEN_HEADER, readCloudSyncToken } from "@/contexts/rider-operations-context";
import { useTranslation } from "@/lib/i18n";
import { ACTIVE_CITY } from "@/lib/omnidrop/cities";
import { readCoveredPoint, type Coordinates } from "@/lib/omnidrop/data";
import { sessionAuthHeaders } from "@/lib/omnidrop/session-client";

const CITY: [number, number] = [ACTIVE_CITY.center.latitude, ACTIVE_CITY.center.longitude];
const STREET_ZOOM = 17;

/**
 * The customer confirms the exact point of an address: the map moves under a
 * fixed pin. It opens on the saved point or, without one, looks the typed
 * address up; the phone's GPS can place it too. Nothing is chosen until the
 * map has moved from the city center and "confirm" is tapped.
 */
export function LocationPicker({
  address,
  initial,
  onConfirm,
}: {
  address: string;
  initial: Coordinates | null;
  onConfirm: (point: Coordinates) => void;
}) {
  const { t } = useTranslation();
  const { previewMode } = usePiAuth();
  const [map, setMap] = useState<LeafletMap | null>(null);
  const [center, setCenter] = useState<Coordinates | null>(initial);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const alive = useRef(true);
  /** False while the map only shows the city: its center is nobody's address. */
  const chosen = useRef(initial !== null);
  // The search runs on the server and needs a session: the open demo has none.
  const syncToken = useMemo(readCloudSyncToken, []);
  const canSearch = !previewMode || Boolean(syncToken);
  const covered = center ? readCoveredPoint(center) : null;

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  useEffect(() => {
    if (!map) return;
    const onTouch = () => {
      chosen.current = true;
    };
    const onMove = () => {
      if (!chosen.current) return;
      const { lat, lng } = map.getCenter();
      setCenter({ latitude: Math.round(lat * 1e6) / 1e6, longitude: Math.round(lng * 1e6) / 1e6 });
    };
    // A notice or the phone's keyboard resizes the map: Leaflet must measure it
    // again or its center stops being the place under the pin.
    const resized = new ResizeObserver(() => map.invalidateSize({ animate: false }));
    resized.observe(map.getContainer());
    map.on("dragstart keydown", onTouch);
    map.on("moveend", onMove);
    return () => {
      resized.disconnect();
      map.off("dragstart keydown", onTouch);
      map.off("moveend", onMove);
    };
  }, [map]);

  function settle(point: Coordinates | null) {
    if (!alive.current) return;
    setBusy(false);
    setFailed(point === null);
    if (!point) return;
    chosen.current = true;
    map?.setView([point.latitude, point.longitude], STREET_ZOOM, { animate: false });
  }

  async function searchAddress() {
    setBusy(true);
    setFailed(false);
    try {
      const response = await fetch("/api/geocode", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          ...(syncToken ? { [SYNC_TOKEN_HEADER]: syncToken } : sessionAuthHeaders()),
        },
        body: JSON.stringify({ address }),
        credentials: "include",
        cache: "no-store",
        signal: AbortSignal.timeout(10_000),
      });
      const data = (await response.json()) as { point?: unknown };
      settle(response.ok ? readCoveredPoint(data.point) : null);
    } catch {
      settle(null);
    }
  }

  function locateMe() {
    if (!navigator.geolocation) return settle(null);
    setBusy(true);
    setFailed(false);
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => settle({ latitude: coords.latitude, longitude: coords.longitude }),
      () => settle(null),
      { enableHighAccuracy: true, maximumAge: 30_000, timeout: 12_000 },
    );
  }

  // First look: the typed address, unless its point was already confirmed.
  useEffect(() => {
    if (map && !initial && canSearch) void searchAddress();
    // Once per opening, when the map is ready.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map]);

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <p className="text-sm text-muted-foreground">
        <span className="block truncate font-semibold text-foreground">{address}</span>
        {t("customer.point.hint")}
      </p>
      <div dir="ltr" className="relative isolate min-h-0 flex-1 overflow-hidden rounded-2xl border border-border">
        <MapContainer
          ref={setMap}
          center={initial ? [initial.latitude, initial.longitude] : CITY}
          zoom={initial ? STREET_ZOOM : 13}
          maxZoom={19}
          attributionControl={false}
          className="h-full w-full [&_.leaflet-control-zoom_a]:grid [&_.leaflet-control-zoom_a]:min-h-[44px] [&_.leaflet-control-zoom_a]:min-w-[44px] [&_.leaflet-control-zoom_a]:place-items-center"
        >
          <AttributionControl prefix={false} />
          <TileLayer
            attribution='&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a> contributors'
            url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
          />
          <Circle
            center={CITY}
            radius={ACTIVE_CITY.maxRadiusKm * 1000}
            interactive={false}
            pathOptions={{ color: "#154036", weight: 2, dashArray: "6 8", fillOpacity: 0 }}
          />
        </MapContainer>
        {/* The tip of the icon (22 of its 24 units) sits on the exact center. */}
        <MapPin
          aria-hidden="true"
          className="pointer-events-none absolute left-1/2 top-1/2 z-[1000] size-12 -translate-x-1/2 -translate-y-[92%] fill-pi-gold-400 text-pi-violet-900 drop-shadow-lg"
        />
      </div>
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" disabled={busy} onClick={locateMe} className="h-auto min-h-11 flex-1 whitespace-normal">
          <LocateFixed className="size-4" aria-hidden="true" />
          {t("customer.point.mine")}
        </Button>
        {canSearch && (
          <Button type="button" variant="outline" disabled={busy} onClick={() => void searchAddress()} className="h-auto min-h-11 flex-1 whitespace-normal">
            <Search className="size-4" aria-hidden="true" />
            {t("customer.point.search")}
          </Button>
        )}
      </div>
      {(failed || (center && !covered)) && (
        <p role="alert" className="rounded-lg bg-warning px-3 py-2 text-sm text-warning-foreground">
          {t(center && !covered ? "customer.point.outside" : "customer.point.failed")}
        </p>
      )}
      <Button
        type="button"
        disabled={!covered || busy}
        aria-busy={busy}
        onClick={() => covered && onConfirm(covered)}
        className="h-auto min-h-12 whitespace-normal bg-pi-violet-700 text-white hover:bg-pi-violet-600"
      >
        {t("customer.point.confirm")}
      </Button>
    </div>
  );
}
