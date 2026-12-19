import { apiClient } from '../client';
import { ENDPOINTS } from '../endpoints';
import type { DetectionIn, DetectionOut } from '../types';

export const detectionApi = {
  async list(params?: { session_id?: string; limit?: number }): Promise<DetectionOut[]> {
    const { data } = await apiClient.get<DetectionOut[]>(ENDPOINTS.detectionEvents, { params });
    return data;
  },
  async record(payload: DetectionIn): Promise<DetectionOut> {
    const { data } = await apiClient.post<DetectionOut>(ENDPOINTS.detectionEvents, payload);
    return data;
  },
};
