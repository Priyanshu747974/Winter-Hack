import { apiClient } from '../client';
import { ENDPOINTS } from '../endpoints';
import type {
  HazardParseOut,
  Language,
  PhraseOut,
  SpokenText,
  TranscriptIn,
  VoiceHazardOut,
  VoiceHazardSubmit,
  VoiceWarningRequest,
  VoiceWarningResponse,
} from '../types';

export const voiceApi = {
  async getWarnings(payload: VoiceWarningRequest): Promise<VoiceWarningResponse> {
    const { data } = await apiClient.post<VoiceWarningResponse>(ENDPOINTS.voiceWarnings, payload);
    return data;
  },
  async getObstacleAlert(payload: {
    category: string;
    distance_m?: number | null;
    low_visibility?: boolean;
    language?: Language;
  }): Promise<SpokenText> {
    const { data } = await apiClient.post<SpokenText>(ENDPOINTS.voiceObstacleAlert, payload);
    return data;
  },
  async getPhrases(language: Language = 'hi'): Promise<PhraseOut[]> {
    const { data } = await apiClient.get<PhraseOut[]>(ENDPOINTS.voicePhrases, { params: { language } });
    return data;
  },
  async parseHazard(payload: TranscriptIn): Promise<HazardParseOut> {
    const { data } = await apiClient.post<HazardParseOut>(ENDPOINTS.voiceHazardParse, payload);
    return data;
  },
  async submitHazard(payload: VoiceHazardSubmit): Promise<VoiceHazardOut> {
    const { data } = await apiClient.post<VoiceHazardOut>(ENDPOINTS.voiceHazardSubmit, payload);
    return data;
  },
};
