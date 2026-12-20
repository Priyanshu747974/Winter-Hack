import { apiClient } from '../client';
import { ENDPOINTS } from '../endpoints';
import type {
  AccessTokenOut,
  AlertOut,
  HealthOut,
  IntegrationStatus,
  LegacyTrustedContact,
  RiderCreate,
  RiderCreatedOut,
  RiderLogin,
  RiderOut,
  RiderUpdate,
  ShiftLogOut,
  ZoneOut,
} from '../types';

export const systemApi = {
  async getHealth(): Promise<HealthOut> {
    const { data } = await apiClient.get<HealthOut>(ENDPOINTS.health, { timeout: 8000 });
    return data;
  },
  async getIntegrationsStatus(): Promise<IntegrationStatus> {
    const { data } = await apiClient.get<IntegrationStatus>(ENDPOINTS.integrationsStatus, { timeout: 8000 });
    return data;
  },
  async listZones(): Promise<ZoneOut[]> {
    const { data } = await apiClient.get<ZoneOut[]>(ENDPOINTS.zones);
    return data;
  },
};

export const riderApi = {
  async createRider(payload: RiderCreate): Promise<RiderCreatedOut> {
    const { data } = await apiClient.post<RiderCreatedOut>(ENDPOINTS.riders, payload);
    return data;
  },
  async loginRider(payload: RiderLogin): Promise<RiderCreatedOut> {
    const { data } = await apiClient.post<RiderCreatedOut>(ENDPOINTS.riderLogin, payload);
    return data;
  },
  /** End this device's session on the server too. The token is passed in: it is already cleared here. */
  async logoutRider(token: string): Promise<void> {
    await apiClient.post(ENDPOINTS.riderLogout, undefined, {
      headers: { Authorization: `Bearer ${token}` },
    });
  },
  async getRider(riderId: string): Promise<RiderOut> {
    const { data } = await apiClient.get<RiderOut>(ENDPOINTS.rider(riderId));
    return data;
  },
  async updateRider(riderId: string, payload: RiderUpdate): Promise<RiderOut> {
    const { data } = await apiClient.patch<RiderOut>(ENDPOINTS.rider(riderId), payload);
    return data;
  },
  async claimOrRotateToken(riderId: string, currentToken?: string): Promise<AccessTokenOut> {
    const headers = currentToken ? { Authorization: `Bearer ${currentToken}` } : undefined;
    const { data } = await apiClient.post<AccessTokenOut>(
      ENDPOINTS.riderAccessToken(riderId),
      undefined,
      { headers },
    );
    return data;
  },
  async setLegacyTrustedContact(riderId: string, contact: LegacyTrustedContact): Promise<RiderOut> {
    const { data } = await apiClient.put<RiderOut>(ENDPOINTS.riderTrustedContact(riderId), contact);
    return data;
  },
  async removeLegacyTrustedContact(riderId: string): Promise<RiderOut> {
    const { data } = await apiClient.delete<RiderOut>(ENDPOINTS.riderTrustedContact(riderId));
    return data;
  },
  async getRiderAlerts(riderId: string): Promise<AlertOut[]> {
    const { data } = await apiClient.get<AlertOut[]>(ENDPOINTS.riderAlerts(riderId));
    return data;
  },
  async getRiderShiftLogs(riderId: string): Promise<ShiftLogOut[]> {
    const { data } = await apiClient.get<ShiftLogOut[]>(ENDPOINTS.riderShiftLogs(riderId));
    return data;
  },
};
