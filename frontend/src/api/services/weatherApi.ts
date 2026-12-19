import { apiClient } from '../client';
import { ENDPOINTS } from '../endpoints';
import type { CurrentWeatherOut, HourlyWeatherOut } from '../types';

export interface LocationQuery {
  zone?: string;
  lat?: number;
  lon?: number;
}

export const weatherApi = {
  async getCurrent(params: LocationQuery): Promise<CurrentWeatherOut> {
    const { data } = await apiClient.get<CurrentWeatherOut>(ENDPOINTS.weatherCurrent, { params });
    return data;
  },
  async getHourly(params: LocationQuery & { hours?: number }): Promise<HourlyWeatherOut> {
    const { data } = await apiClient.get<HourlyWeatherOut>(ENDPOINTS.weatherHourly, { params });
    return data;
  },
};
