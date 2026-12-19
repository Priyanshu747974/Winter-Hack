import { apiClient } from '../client';
import { ENDPOINTS } from '../endpoints';
import type {
  GeocodeOut,
  ReverseGeocodeOut,
  RouteAnalysisOut,
  RouteGenerateOut,
  RoutePlanRequest,
  RouteRiskOut,
  RouteRiskRequest,
} from '../types';

export const routeApi = {
  async getAlternatives(payload: RoutePlanRequest): Promise<RouteAnalysisOut> {
    const { data } = await apiClient.post<RouteAnalysisOut>(ENDPOINTS.routeAlternatives, payload, {
      timeout: 35000,
    });
    return data;
  },
  async generate(payload: RoutePlanRequest): Promise<RouteGenerateOut> {
    const { data } = await apiClient.post<RouteGenerateOut>(ENDPOINTS.routeGenerate, payload, {
      timeout: 25000,
    });
    return data;
  },
  async legacyRisk(payload: RouteRiskRequest): Promise<RouteRiskOut> {
    const { data } = await apiClient.post<RouteRiskOut>(ENDPOINTS.routeRisk, payload, {
      timeout: 25000,
    });
    return data;
  },
  async geocode(query: string, limit = 5): Promise<GeocodeOut> {
    const { data } = await apiClient.get<GeocodeOut>(ENDPOINTS.routeGeocode, {
      params: { q: query, limit },
    });
    return data;
  },
  async reverseGeocode(lat: number, lon: number): Promise<ReverseGeocodeOut> {
    const { data } = await apiClient.get<ReverseGeocodeOut>(ENDPOINTS.routeReverseGeocode, {
      params: { lat, lon },
    });
    return data;
  },
};
