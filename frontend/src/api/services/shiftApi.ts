import { apiClient } from '../client';
import { ENDPOINTS } from '../endpoints';
import type { ShiftLogCreate, ShiftLogEnd, ShiftLogOut, ShiftPlanOut } from '../types';

export interface ShiftPlanParams {
  zone?: string;
  lat?: number;
  lon?: number;
  date?: string;
  hill_mode?: boolean;
  riding_speed_kmh?: number;
}

export const shiftApi = {
  async getPlan(params: ShiftPlanParams): Promise<ShiftPlanOut> {
    const { data } = await apiClient.get<ShiftPlanOut>(ENDPOINTS.shiftPlan, { params });
    return data;
  },
  async startLog(payload: ShiftLogCreate): Promise<ShiftLogOut> {
    const { data } = await apiClient.post<ShiftLogOut>(ENDPOINTS.shiftLogs, payload);
    return data;
  },
  async endLog(logId: string, payload?: ShiftLogEnd): Promise<ShiftLogOut> {
    const { data } = await apiClient.post<ShiftLogOut>(ENDPOINTS.shiftLogEnd(logId), payload ?? {});
    return data;
  },
  async getLog(logId: string): Promise<ShiftLogOut> {
    const { data } = await apiClient.get<ShiftLogOut>(ENDPOINTS.shiftLog(logId));
    return data;
  },
};
