import { useMediaQuery } from './useMediaQuery';

export const COARSE_QUERY = '(pointer: coarse), (max-width: 719px)';

export function useCoarse(): boolean {
  return useMediaQuery(COARSE_QUERY);
}
