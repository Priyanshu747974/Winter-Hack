import { MapPin } from 'lucide-react';
import { useZonesQuery } from '../../hooks/useBackendStatus';
import { useRider } from '../../context/RiderContext';

export function ZoneSelector({
  value,
  onChange,
  className = '',
  id = 'zone-selector',
}: {
  value: string;
  onChange: (zoneId: string) => void;
  className?: string;
  id?: string;
}) {
  const { t } = useRider();
  const zonesQuery = useZonesQuery();

  return (
    <div className={`relative flex items-center ${className}`}>
      <MapPin className="pointer-events-none absolute left-3 h-4 w-4 text-cyan-400" aria-hidden="true" />
      <label htmlFor={id} className="sr-only">
        {t.common.selectZone}
      </label>
      <select
        id={id}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="min-h-[40px] w-full rounded-xl border border-slate-700 bg-[#0b192c] py-2 pl-9 pr-8 text-sm text-slate-100 focus:border-cyan-400"
      >
        <option value="">{zonesQuery.isLoading ? t.common.loading : t.common.selectZone}</option>
        {zonesQuery.data?.map((z) => (
          <option key={z.id} value={z.id}>
            {z.name} ({z.city}){z.is_hill ? ' • Hill' : ''}
          </option>
        ))}
      </select>
    </div>
  );
}
