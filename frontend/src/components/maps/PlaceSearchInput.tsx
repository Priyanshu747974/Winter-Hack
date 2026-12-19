import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Loader2, MapPin, Search, X } from 'lucide-react';
import { routeApi } from '../../api/services/routeApi';
import type { Place } from '../../api/types';
import { useDebounce } from '../../hooks/useDebounce';

export function PlaceSearchInput({
  id,
  label,
  value,
  onChangeText,
  onSelectPlace,
  placeholder = 'Search place (min 2 chars)…',
}: {
  id: string;
  label: string;
  value: string;
  onChangeText: (v: string) => void;
  onSelectPlace: (place: Place) => void;
  placeholder?: string;
}) {
  const [open, setOpen] = useState(false);
  const debounced = useDebounce(value.trim(), 500);

  const geocodeQuery = useQuery({
    queryKey: ['route', 'geocode', debounced],
    queryFn: () => routeApi.geocode(debounced, 5),
    enabled: open && debounced.length >= 2,
    staleTime: 5 * 60_000,
    retry: 1,
  });

  return (
    <div className="relative">
      <label htmlFor={id} className="mb-1 block text-xs font-medium text-slate-300">
        {label}
      </label>
      <div className="relative flex items-center">
        <Search className="pointer-events-none absolute left-3 h-4 w-4 text-slate-400" aria-hidden="true" />
        <input
          id={id}
          type="text"
          value={value}
          onChange={(e) => {
            onChangeText(e.target.value);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onBlur={() => window.setTimeout(() => setOpen(false), 180)}
          placeholder={placeholder}
          autoComplete="off"
          className="min-h-[42px] w-full rounded-xl border border-slate-700 bg-[#07111f] pl-9 pr-9 text-sm text-white placeholder:text-slate-500 focus:border-cyan-400"
        />
        {value && (
          <button
            type="button"
            onClick={() => {
              onChangeText('');
              setOpen(false);
            }}
            aria-label={`Clear ${label}`}
            className="absolute right-2.5 text-slate-400 hover:text-white cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      {open && debounced.length >= 2 && (
        <div className="absolute left-0 right-0 top-full z-50 mt-1.5 max-h-60 overflow-y-auto rounded-xl border border-slate-700 bg-[#0b192c] shadow-2xl">
          {geocodeQuery.isLoading ? (
            <div className="flex items-center gap-2 px-3 py-3 text-xs text-slate-400">
              <Loader2 className="h-3.5 w-3.5 animate-spin text-cyan-400" />
              Searching OpenStreetMap Nominatim…
            </div>
          ) : geocodeQuery.isError ? (
            <p className="px-3 py-3 text-xs text-red-300">
              Search unavailable right now. You can click directly on the map.
            </p>
          ) : geocodeQuery.data && geocodeQuery.data.results.length > 0 ? (
            <ul role="listbox">
              {geocodeQuery.data.results.map((place, idx) => (
                <li key={`${place.location.lat}-${place.location.lon}-${idx}`}>
                  <button
                    type="button"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      onSelectPlace(place);
                      setOpen(false);
                    }}
                    className="flex w-full items-start gap-2.5 px-3 py-2.5 text-left text-xs text-slate-200 hover:bg-slate-800/80 cursor-pointer"
                  >
                    <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-cyan-400" />
                    <span className="line-clamp-2">{place.display_name}</span>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="px-3 py-3 text-xs text-slate-400">No matching places found.</p>
          )}
        </div>
      )}
    </div>
  );
}
