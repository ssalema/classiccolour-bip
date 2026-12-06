import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { settingsApi } from '../../api/services';
import { queryKeys } from '../../api/queryKeys';
import { useSiteSettings } from '../../hooks/useSiteSettings';

/** Fetches the private settings (print flags, footer, GSTIN) once; shared by preview, print and PDF. */
export const businessQuery = {
  queryKey: queryKeys.privateSettings,
  queryFn: () => settingsApi.get().then((r) => r.data),
  staleTime: 5 * 60 * 1000,
};

/** Business details for the printed bill: private settings, or the public branding until they load. */
export function useBillBusiness() {
  const { settings: publicSettings, logoUrl } = useSiteSettings();
  const { data } = useQuery(businessQuery);
  const business = useMemo(() => ({ ...publicSettings, ...(data ?? {}) }), [publicSettings, data]);
  return { business, logoUrl: business.logo?.url || logoUrl || '' };
}
