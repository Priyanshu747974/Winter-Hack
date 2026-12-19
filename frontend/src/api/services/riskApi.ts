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
  async compare(zones?: string[], riding_speed_kmh?: number): Promise<CompareOut> {
    const search = new URLSearchParams();
    if (zones && zones.length > 0) {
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
