import { useQuery } from '@tanstack/react-query';
import api from '../lib/api';

export interface PublicTenant {
  id: string;
  name: string;
  subdomain: string | null;
}

/**
 * Staff self-registration looks up ONE restaurant by its address
 * (subdomain). The backend no longer returns the full tenant list to
 * anonymous callers, so an empty/short code never hits the API.
 */
export const useGetPublicTenants = (subdomain: string) => {
  const slug = subdomain.trim().toLowerCase();
  return useQuery({
    queryKey: ['tenants', 'public', slug],
    enabled: slug.length >= 2,
    queryFn: async (): Promise<PublicTenant[]> => {
      const response = await api.get('/tenants/public', {
        params: { subdomain: slug },
      });
      return response.data;
    },
  });
};
