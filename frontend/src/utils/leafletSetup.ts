import L from 'leaflet';
import markerIcon2x from 'leaflet/dist/images/marker-icon-2x.png';
import markerIcon from 'leaflet/dist/images/marker-icon.png';
import markerShadow from 'leaflet/dist/images/marker-shadow.png';

let configured = false;

export function ensureLeafletIcons(): void {
  if (configured) return;
  configured = true;
  L.Icon.Default.mergeOptions({
    iconRetinaUrl: markerIcon2x,
    iconUrl: markerIcon,
    shadowUrl: markerShadow,
  });
}

export function createColoredPinIcon(color: string, label: string): L.DivIcon {
  return L.divIcon({
    className: 'nr-map-pin',
    html: `<div style="
      width:30px;height:30px;border-radius:9999px;
      background:${color};border:3px solid #07111f;
      box-shadow:0 4px 14px rgba(0,0,0,0.45);
      display:flex;align-items:center;justify-content:center;
      color:#07111f;font-weight:800;font-size:12px;
    ">${label}</div>`,
    iconSize: [30, 30],
    iconAnchor: [15, 15],
    popupAnchor: [0, -14],
  });
}
