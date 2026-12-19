import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Crosshair, Loader2, MapPin, Search, X } from 'lucide-react';
import { toast } from 'sonner';
import { routeApi } from '../../api/services/routeApi';
import { INDIA_QUICK_CITIES } from '../../constants/locations';
import type { ActiveLocation } from '../../context/RiderContext';
import { useDebounce } from '../../hooks/useDebounce';

export function LocationPicker({
  id = 'location-search',
  value,
  onChange,
  showPresets = false,
  placeholder = 'Search any city or area in India…',
  className = '',
}: {
  id?: string;
  value: ActiveLocation | null;
  onChange: (loc: ActiveLocation) => void;
  showPresets?: boolean;
  placeholder?: string;
  className?: string;
}) {
  const [query, setQuery] = useState(value?.name ?? '');
  const [open, setOpen] = useState(false);
  const [gpsBusy, setGpsBusy] = useState(false);
  const debounced = useDebounce(query.trim(), 400);

  const geocodeQuery = useQuery({
    queryKey: ['route', 'geocode', debounced],
    queryFn: () => routeApi.geocode(debounced, 6),
    enabled: open && debounced.length >= 2,
    staleTime: 5 * 60_000,
    retry: 1,
  });

  const handleUseGps = () => {
    if (!navigator.geolocation) {
      toast.error('Location access is not supported in this browser.');
      return;
    }
    setGpsBusy(true);
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const lat = Number(pos.coords.latitude.toFixed(5));
        const lon = Number(pos.coords.longitude.toFixed(5));
        let label = `${lat}, ${lon}`;
        try {
          const rev = await routeApi.reverseGeocode(lat, lon);
          if (rev.place?.display_name) {
            label = rev.place.display_name.split(',').slice(0, 2).join(', ').trim();
          }
        } catch {
          // keep coordinates if reverse lookup unavailable
        }
        onChange({ name: label, lat, lon, zoneId: null });
        setQuery(label);
        setOpen(false);
        setGpsBusy(false);
        toast.success(`Location set to ${label}`);
      },
      () => {
        setGpsBusy(false);
        toast.error('Location permission denied. Search any city or area instead.');
      },
      { enableHighAccuracy: true, timeout: 10000 },
    );
  };

  return (
    <div className={`space-y-2 ${className}`}>
      <div className="flex items-center gap-2">
        <div className="relative flex-1">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#5A5E5B]"
            aria-hidden="true"
          />
          <label htmlFor={id} className="sr-only">
            Search location anywhere in India
          </label>
          <input
            id={id}
            type="text"
            value={open ? query : value?.name ?? query}
            onChange={(e) => {
              setQuery(e.target.value);
              setOpen(true);
            }}
            onFocus={() => {
              setQuery('');
              setOpen(true);
            }}
            onBlur={() => window.setTimeout(() => setOpen(false), 180)}
            placeholder={value?.name || placeholder}
            autoComplete="off"
            className="min-h-[40px] w-full rounded-lg border border-[#D6D3C9] bg-white pl-9 pr-8 text-sm text-[#171918] placeholder:text-[#78716C] focus:border-[#0E5A4E]"
          />
          {(open ? query : value?.name) && (
            <button
              type="button"
              onMouseDown={(e) => {
                e.preventDefault();
                setQuery('');
                setOpen(true);
              }}
              aria-label="Clear location search"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#78716C] hover:text-[#171918] cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          )}

          {open && debounced.length >= 2 && (
            <div className="absolute left-0 right-0 top-full z-50 mt-1.5 max-h-64 overflow-y-auto rounded-lg border border-[#DDDAD0] bg-white shadow-lg">
              {geocodeQuery.isLoading ? (
                <div className="flex items-center gap-2 px-3 py-3 text-xs text-[#5A5E5B]">
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-[#0E5A4E]" />
                  Searching locations across India…
                </div>
              ) : geocodeQuery.isError ? (
                <p className="px-3 py-3 text-xs text-[#B42318]">
                  Search is temporarily unavailable. Try GPS or a quick city below.
                </p>
              ) : geocodeQuery.data && geocodeQuery.data.results.length > 0 ? (
                <ul role="listbox">
                  {geocodeQuery.data.results.map((place, idx) => {
                    const shortName = place.display_name.split(',').slice(0, 2).join(', ').trim();
                    return (
                      <li key={`${place.location.lat}-${place.location.lon}-${idx}`}>
                        <button
                          type="button"
                          onMouseDown={(e) => {
                            e.preventDefault();
                            onChange({
                              name: shortName,
                              lat: place.location.lat,
                              lon: place.location.lon,
                              zoneId: null,
                            });
                            setQuery(shortName);
                            setOpen(false);
                          }}
                          className="flex w-full items-start gap-2.5 px-3 py-2.5 text-left text-xs text-[#171918] hover:bg-[#F4F3EF] cursor-pointer"
                        >
                          <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#0E5A4E]" />
                          <span className="line-clamp-2">{place.display_name}</span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <p className="px-3 py-3 text-xs text-[#5A5E5B]">No matching places found in India.</p>
              )}
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={handleUseGps}
          disabled={gpsBusy}
          title="Use current GPS location"
          className="inline-flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-lg border border-[#D6D3C9] bg-white px-3 text-xs font-medium text-[#171918] hover:bg-[#ECEAE3] disabled:opacity-50 cursor-pointer"
        >
          {gpsBusy ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin text-[#0E5A4E]" />
          ) : (
            <Crosshair className="h-3.5 w-3.5 text-[#0E5A4E]" />
          )}
          <span className="hidden sm:inline">GPS</span>
        </button>
      </div>

      {showPresets && (
        <div className="flex flex-wrap gap-1.5">
          {INDIA_QUICK_CITIES.map((city) => {
            const active =
              value && Math.abs(value.lat - city.lat) < 0.02 && Math.abs(value.lon - city.lon) < 0.02;
            return (
              <button
                key={city.name}
                type="button"
                onClick={() => {
                  onChange(city);
                  setQuery(city.name);
                  setOpen(false);
                }}
                className={`rounded-md border px-2.5 py-1 text-xs font-medium transition cursor-pointer ${
                  active
                    ? 'border-[#0E5A4E] bg-[#0E5A4E] text-white'
                    : 'border-[#DDDAD0] bg-white text-[#3F4441] hover:border-[#0E5A4E]/50 hover:text-[#171918]'
                }`}
              >
                {city.name}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
