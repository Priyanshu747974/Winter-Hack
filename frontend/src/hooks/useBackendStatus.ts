import { useQuery } from '@tanstack/react-query';
import { systemApi } from '../api/services/riderApi';

export function useHealthQuery() {
  return useQuery({
    queryKey: ['system', 'health'],
    queryFn: systemApi.getHealth,
    refetchInterval: 60_000,
    retry: 1,
    staleTime: 30_000,
  });
}

export function useIntegrationsStatusQuery() {
  return useQuery({
    queryKey: ['system', 'integrations'],
    queryFn: systemApi.getIntegrationsStatus,
    retry: 1,
    staleTime: 60_000,
  });
}

export function useZonesQuery() {
  return useQuery({
    queryKey: ['system', 'zones'],
    queryFn: systemApi.listZones,
    staleTime: 5 * 60_000,
    retry: 2,
  });
}
