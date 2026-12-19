import { apiClient } from '../client';
import { ENDPOINTS } from '../endpoints';
import type { ContactCreate, ContactOut, ContactTestOut, ContactUpdate } from '../types';

export const contactApi = {
  async list(): Promise<ContactOut[]> {
    const { data } = await apiClient.get<ContactOut[]>(ENDPOINTS.trustedContacts);
    return data;
  },
  async create(payload: ContactCreate): Promise<ContactOut> {
    const { data } = await apiClient.post<ContactOut>(ENDPOINTS.trustedContacts, payload);
    return data;
  },
  async update(contactId: string, payload: ContactUpdate): Promise<ContactOut> {
    const { data } = await apiClient.patch<ContactOut>(ENDPOINTS.trustedContact(contactId), payload);
    return data;
  },
  async remove(contactId: string): Promise<void> {
    await apiClient.delete(ENDPOINTS.trustedContact(contactId));
  },
  async refreshVerification(contactId: string): Promise<ContactOut> {
    const { data } = await apiClient.post<ContactOut>(ENDPOINTS.trustedContactRefresh(contactId));
    return data;
  },
  async resendVerification(contactId: string): Promise<ContactOut> {
    const { data } = await apiClient.post<ContactOut>(ENDPOINTS.trustedContactResend(contactId));
    return data;
  },
  async sendTest(contactId: string): Promise<ContactTestOut> {
    const { data } = await apiClient.post<ContactTestOut>(ENDPOINTS.trustedContactTest(contactId));
    return data;
  },
};
