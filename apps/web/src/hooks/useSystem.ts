import { useQuery } from '@tanstack/react-query';
import { systemApi } from '../api/system';
import { queryKeys } from './queryKeys';

export function useCurrentUser() {
  return useQuery({ queryKey: queryKeys.me, queryFn: systemApi.me, staleTime: 5 * 60_000 });
}

export function useOverview() {
  return useQuery({
    queryKey: queryKeys.overview,
    queryFn: systemApi.overview,
    refetchInterval: 60_000,
  });
}
