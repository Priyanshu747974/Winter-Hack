import { apiClient } from '../client';
import { ENDPOINTS } from '../endpoints';
import type {
  AuditEventOut,
  CheckinOut,
  LocationUpdate,
  LocationUpdateOut,
  SessionOut,
  SessionStart,
} from '../types';

export const safetyApi = {
  async startSession(payload: SessionStart): Promise<SessionOut> {
    const { data } = await apiClient.post<SessionOut>(ENDPOINTS.safetySessions, payload);
    return data;
  },
  async getActiveSession(): Promise<SessionOut> {
    const { data } = await apiClient.get<SessionOut>(ENDPOINTS.safetySessionActive);
    return data;
  },
  async getSession(sessionId: string): Promise<SessionOut> {
    const { data } = await apiClient.get<SessionOut>(ENDPOINTS.safetySession(sessionId));
    return data;
  },
  async pauseSession(sessionId: string, minutes: number): Promise<SessionOut> {
    const { data } = await apiClient.post<SessionOut>(ENDPOINTS.safetySessionPause(sessionId), { minutes });
    return data;
  },
  async breakSession(sessionId: string, minutes: number): Promise<SessionOut> {
    const { data } = await apiClient.post<SessionOut>(ENDPOINTS.safetySessionBreak(sessionId), { minutes });
    return data;
  },
  async resumeSession(sessionId: string): Promise<SessionOut> {
    const { data } = await apiClient.post<SessionOut>(ENDPOINTS.safetySessionResume(sessionId));
    return data;
  },
  async endSession(sessionId: string): Promise<SessionOut> {
    const { data } = await apiClient.post<SessionOut>(ENDPOINTS.safetySessionEnd(sessionId));
    return data;
  },
  async getSessionEvents(sessionId: string): Promise<AuditEventOut[]> {
    const { data } = await apiClient.get<AuditEventOut[]>(ENDPOINTS.safetySessionEvents(sessionId));
    return data;
  },
  async sendLocationUpdate(payload: LocationUpdate): Promise<LocationUpdateOut> {
    const { data } = await apiClient.post<LocationUpdateOut>(ENDPOINTS.safetyLocationUpdate, payload);
    return data;
  },
  async getPendingCheckins(): Promise<CheckinOut[]> {
    const { data } = await apiClient.get<CheckinOut[]>(ENDPOINTS.safetyCheckinsPending);
    return data;
  },
  async confirmCheckin(checkinId: string): Promise<CheckinOut> {
    const { data } = await apiClient.post<CheckinOut>(ENDPOINTS.safetyCheckinConfirm(checkinId));
    return data;
  },
};
