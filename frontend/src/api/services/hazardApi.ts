import { apiClient } from '../client';
import { ENDPOINTS } from '../endpoints';
import type { AlertCreate, AlertOut, AlertStatus, HazardCreate, HazardOut, NearbyHazardsOut } from '../types';

export const hazardApi = {
  async create(payload: HazardCreate): Promise<HazardOut> {
    const { data } = await apiClient.post<HazardOut>(ENDPOINTS.hazards, payload);
    return data;
  },
  async getNearby(lat: number, lon: number, radius_m = 5000): Promise<NearbyHazardsOut> {
    const { data } = await apiClient.get<NearbyHazardsOut>(ENDPOINTS.hazardsNearby, {
      params: { lat, lon, radius_m },
    });
    return data;
  },
  async getOne(hazardId: string): Promise<HazardOut> {
    const { data } = await apiClient.get<HazardOut>(ENDPOINTS.hazard(hazardId));
    return data;
  },
};

export const alertApi = {
  async create(payload: AlertCreate): Promise<AlertOut> {
    const { data } = await apiClient.post<AlertOut>(ENDPOINTS.alerts, payload);
    return data;
  },
  async getOne(alertId: string): Promise<AlertOut> {
    const { data } = await apiClient.get<AlertOut>(ENDPOINTS.alert(alertId));
    return data;
  },
  async updateLocation(alertId: string, lat: number, lon: number): Promise<AlertOut> {
    const { data } = await apiClient.post<AlertOut>(ENDPOINTS.alertLocation(alertId), { lat, lon });
    return data;
  },
  async updateStatus(alertId: string, status: AlertStatus): Promise<AlertOut> {
    const { data } = await apiClient.patch<AlertOut>(ENDPOINTS.alertStatus(alertId), { status });
    return data;
  },
};
