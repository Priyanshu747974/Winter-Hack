import { apiClient } from '../client';
import { ENDPOINTS } from '../endpoints';
import type {
  CompareOut,
  CurrentRiskOut,
  HourlyRiskOut,
  MethodologyOut,
  RiskExplanationOut,
} from '../types';

export interface RiskQuery {
  zone?: string;
  lat?: number;
  lon?: number;
  hill_mode?: boolean;
  riding_speed_kmh?: number;
}

export const riskApi = {
  async getCurrent(params: RiskQuery): Promise<CurrentRiskOut> {
    const { data } = await apiClient.get<CurrentRiskOut>(ENDPOINTS.riskCurrent, { params });
    return data;
  },
  async getHourly(params: RiskQuery & { hours?: number }): Promise<HourlyRiskOut> {
    const { data } = await apiClient.get<HourlyRiskOut>(ENDPOINTS.riskHourly, { params });
    return data;
  },
  async getExplain(params: RiskQuery & { at?: string }): Promise<RiskExplanationOut> {
    const { data } = await apiClient.get<RiskExplanationOut>(ENDPOINTS.riskExplain, { params });
    return data;
  },
  async compare(
    zones?: string[],
    riding_speed_kmh?: number,
    coords?: {
      a: { lat: number; lon: number; name: string };
      b: { lat: number; lon: number; name: string };
    },
  ): Promise<CompareOut> {
    const search = new URLSearchParams();
    if (coords) {
      search.set('a_lat', String(coords.a.lat));
      search.set('a_lon', String(coords.a.lon));
      search.set('a_name', coords.a.name);
      search.set('b_lat', String(coords.b.lat));
      search.set('b_lon', String(coords.b.lon));
      search.set('b_name', coords.b.name);
    } else if (zones && zones.length > 0) {
      zones.forEach((z) => search.append('zones', z));
    }
    if (riding_speed_kmh !== undefined) {
      search.set('riding_speed_kmh', String(riding_speed_kmh));
    }
    const qs = search.toString();
    const { data } = await apiClient.get<CompareOut>(
      qs ? `${ENDPOINTS.riskCompare}?${qs}` : ENDPOINTS.riskCompare,
    );
    return data;
  },
  async getMethodology(): Promise<MethodologyOut> {
    const { data } = await apiClient.get<MethodologyOut>(ENDPOINTS.riskMethodology);
    return data;
  },
};
