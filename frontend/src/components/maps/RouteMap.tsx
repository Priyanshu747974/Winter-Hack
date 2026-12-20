import { useEffect, useMemo } from 'react';
import L from 'leaflet';
import { CircleMarker, GeoJSON, MapContainer, Marker, Popup, TileLayer, useMap, useMapEvents } from 'react-leaflet';
import type {
  AnalysedRoute,
  Coordinates,
  NearbyHazard,
  RouteSegmentOut,
} from '../../api/types';
import { RISK_COLORS } from '../../constants/hazards';
import { createColoredPinIcon, ensureLeafletIcons } from '../../utils/leafletSetup';

ensureLeafletIcons();

const DEFAULT_CENTER: [number, number] = [22.9734, 78.6569]; // India center for initial map viewport only

function MapClickHandler({ onMapClick }: { onMapClick?: (coords: Coordinates) => void }) {
  useMapEvents({
    click(e) {
      onMapClick?.({
        lat: Number(e.latlng.lat.toFixed(6)),
        lon: Number(e.latlng.lng.toFixed(6)),
      });
    },
  });
  return null;
}

function BoundsController({
  pickup,
  drop,
  routes,
}: {
  pickup: Coordinates | null;
  drop: Coordinates | null;
  routes: AnalysedRoute[];
}) {
  const map = useMap();

  useEffect(() => {
    const latLngs: [number, number][] = [];
    if (routes.length > 0) {
      for (const route of routes) {
        // GeoJSON geometry coordinates are [lon, lat] — flip for Leaflet [lat, lon]
        for (const [lon, lat] of route.geometry.coordinates) {
          latLngs.push([lat, lon]);
        }
      }
    } else {
      if (pickup) latLngs.push([pickup.lat, pickup.lon]);
      if (drop) latLngs.push([drop.lat, drop.lon]);
    }
    if (latLngs.length >= 2) {
      map.fitBounds(L.latLngBounds(latLngs), { padding: [44, 44], maxZoom: 15 });
    } else if (latLngs.length === 1) {
      map.setView(latLngs[0], 13);
    }
  }, [map, pickup, drop, routes]);

  return null;
}

function FollowRider({ position }: { position: Coordinates | null }) {
  const map = useMap();
  const following = position !== null;

  useEffect(() => {
    if (following) map.setZoom(Math.max(map.getZoom(), 16));
  }, [map, following]);

  useEffect(() => {
    if (position) map.panTo([position.lat, position.lon]);
  }, [map, position]);

  return null;
}

export function RouteMap({
  pickup,
  drop,
  routes,
  selectedRouteId,
  selectedSegmentId,
  hazards = [],
  rider = null,
  onMapClick,
  onSelectRoute,
  onSelectSegment,
  heightClass = 'h-[460px] lg:h-[620px]',
}: {
  pickup: Coordinates | null;
  drop: Coordinates | null;
  routes: AnalysedRoute[];
  selectedRouteId: string | null;
  selectedSegmentId: string | null;
  hazards?: NearbyHazard[];
  /** Live position; the map follows it. */
  rider?: Coordinates | null;
  onMapClick?: (coords: Coordinates) => void;
  onSelectRoute?: (routeId: string) => void;
  onSelectSegment?: (segment: RouteSegmentOut) => void;
  heightClass?: string;
}) {
  const pickupIcon = useMemo(() => createColoredPinIcon('#0E5A4E', 'P'), []);
  const dropIcon = useMemo(() => createColoredPinIcon('#B42318', 'D'), []);
  const hazardIcon = useMemo(() => createColoredPinIcon('#D97706', '!'), []);

  // Draw non-selected routes underneath so the selected route sits cleanly on top
  const orderedRoutes = useMemo(() => {
    return [...routes].sort((a, b) => {
      if (a.route_id === selectedRouteId) return 1;
      if (b.route_id === selectedRouteId) return -1;
      if (a.recommended) return 1;
      if (b.recommended) return -1;
      return 0;
    });
  }, [routes, selectedRouteId]);

  return (
    <div className={`relative w-full overflow-hidden rounded-xl border border-[#DDDAD0] ${heightClass}`}>
      <MapContainer center={DEFAULT_CENTER} zoom={pickup || drop ? 11 : 5} className="h-full w-full" scrollWheelZoom>
        <TileLayer
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
          url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
        />
        <MapClickHandler onMapClick={onMapClick} />
        <BoundsController pickup={pickup} drop={drop} routes={routes} />
        <FollowRider position={rider} />

        {/* Alternative route underlays */}
        {orderedRoutes
          .filter((r) => r.route_id !== selectedRouteId)
          .map((route) => (
            <GeoJSON
              key={`alt-${route.route_id}`}
              data={{
                type: 'Feature',
                properties: { route_id: route.route_id },
                geometry: route.geometry,
              } as GeoJSON.Feature}
              style={{
                color: route.excluded ? '#7f1d1d' : '#64748b',
                weight: route.recommended ? 6 : 4,
                opacity: 0.55,
                dashArray: route.excluded ? '6 6' : undefined,
              }}
              eventHandlers={{
                click: () => onSelectRoute?.(route.route_id),
              }}
            />
          ))}

        {/* Selected route rendered segment-by-segment using exact backend risk color */}
        {orderedRoutes
          .filter((r) => r.route_id === selectedRouteId)
          .flatMap((route) =>
            route.segments.map((seg) => {
              const color = seg.risk.color || RISK_COLORS.unknown;
              const isSegSelected = seg.segment_id === selectedSegmentId;
              return (
                <GeoJSON
                  key={`${seg.segment_id}-${isSegSelected ? 'sel' : 'norm'}`}
                  data={{
                    type: 'Feature',
                    properties: { segment_id: seg.segment_id },
                    geometry: seg.geometry,
                  } as GeoJSON.Feature}
                  style={{
                    color: isSegSelected ? '#0E5A4E' : color,
                    weight: isSegSelected ? 10 : seg.closure ? 8 : 7,
                    opacity: 0.96,
                    dashArray: seg.closure ? '8 6' : undefined,
                  }}
                  eventHandlers={{
                    click: (e) => {
                      L.DomEvent.stopPropagation(e);
                      onSelectSegment?.(seg);
                    },
                  }}
                />
              );
            }),
          )}

        {pickup && (
          <Marker position={[pickup.lat, pickup.lon]} icon={pickupIcon}>
            <Popup>
              <strong>Pickup</strong>
              <br />
              {pickup.lat.toFixed(5)}, {pickup.lon.toFixed(5)}
            </Popup>
          </Marker>
        )}
        {drop && (
          <Marker position={[drop.lat, drop.lon]} icon={dropIcon}>
            <Popup>
              <strong>Drop</strong>
              <br />
              {drop.lat.toFixed(5)}, {drop.lon.toFixed(5)}
            </Popup>
          </Marker>
        )}

        {rider && (
          <CircleMarker
            center={[rider.lat, rider.lon]}
            radius={9}
            pathOptions={{ color: '#FFFFFF', weight: 3, fillColor: '#1D4ED8', fillOpacity: 1 }}
          />
        )}

        {hazards.map((h) => (
          <Marker key={h.id} position={[h.lat, h.lon]} icon={hazardIcon}>
            <Popup>
              <strong className="capitalize">{h.type.replace('_', ' ')}</strong> (sev {h.severity})
              <br />
              Source: {h.source} • {Math.round(h.distance_m)} m away
              {h.note && (
                <>
                  <br />
                  <span>{h.note}</span>
                </>
              )}
            </Popup>
          </Marker>
        ))}
      </MapContainer>

      {/* Risk Color Legend */}
      <div className="pointer-events-none absolute bottom-3 left-3 z-[400] flex flex-wrap items-center gap-3 rounded-lg border border-[#DDDAD0] bg-white/95 px-3 py-1.5 text-[11px] font-medium text-[#171918] shadow-sm">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full" style={{ background: RISK_COLORS.green }} /> Low
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full" style={{ background: RISK_COLORS.amber }} /> Moderate
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full" style={{ background: RISK_COLORS.red }} /> High
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full" style={{ background: RISK_COLORS.unknown }} /> Unassessed
        </span>
      </div>
    </div>
  );
}
