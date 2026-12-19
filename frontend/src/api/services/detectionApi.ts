import { apiClient } from '../client';
import { ENDPOINTS } from '../endpoints';
import type { DetectionIn, DetectionOut, NearbyDetectionsOut } from '../types';

export const detectionApi = {
  async record(payload: DetectionIn): Promise<DetectionOut> {
    const { data } = await apiClient.post<DetectionOut>(ENDPOINTS.detectionEvents, payload);
    return data;
  },
  async list(params?: { session_id?: string; limit?: number }): Promise<DetectionOut[]> {
    const { data } = await apiClient.get<DetectionOut[]>(ENDPOINTS.detectionEvents, { params });
    return data;
  },
  async getNearby(params: {
    lat: number;
    lon: number;
    radius_m?: number;
    max_age_min?: number;
    low_visibility?: boolean;
  }): Promise<NearbyDetectionsOut> {
    const { data } = await apiClient.get<NearbyDetectionsOut>(ENDPOINTS.detectionEventsNearby, { params });
    return data;
  },
};
