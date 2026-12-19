import { apiClient } from '../client';
import { ENDPOINTS } from '../endpoints';
import type { NotificationOut } from '../types';

export const notificationApi = {
  async list(params?: { session_id?: string; limit?: number }): Promise<NotificationOut[]> {
    const { data } = await apiClient.get<NotificationOut[]>(ENDPOINTS.notifications, { params });
    return data;
  },
};
