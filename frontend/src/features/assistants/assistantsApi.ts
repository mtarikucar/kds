import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../lib/api';

/** AI assistants (Claude, ChatGPT ...) a person has let into the restaurant. */
export type AssistantAccess = 'read' | 'write';

export interface AssistantConnection {
  id: string;
  clientName: string;
  access: AssistantAccess;
  userName: string;
  own: boolean;
  createdAt: string;
  lastUsedAt: string | null;
}

export interface AssistantRequest {
  clientName: string;
  /** Whose app it is, when the app proves it; else null. */
  clientHost: string | null;
  /** Where the access goes. */
  host: string;
  onThisDevice: boolean;
  access: AssistantAccess;
}

const KEY = ['assistants'];

export const useAssistants = () =>
  useQuery({
    queryKey: KEY,
    queryFn: async () =>
      (await api.get<{ url: string; connections: AssistantConnection[] }>('/v1/assistants')).data,
  });

export const useDisconnectAssistant = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.delete(`/v1/assistants/${id}`),
    onSettled: () => qc.invalidateQueries({ queryKey: KEY }),
  });
};

export const useAssistantRequest = (id: string | null, enabled: boolean) =>
  useQuery({
    queryKey: ['assistant-request', id],
    enabled: enabled && !!id,
    retry: false,
    refetchOnWindowFocus: false,
    queryFn: async () =>
      (await api.get<AssistantRequest>(`/v1/assistants/requests/${encodeURIComponent(id!)}`)).data,
  });

export const useAnswerAssistant = (id: string | null) =>
  useMutation({
    mutationFn: async (access: AssistantAccess | null) => {
      const path = `/v1/assistants/requests/${encodeURIComponent(id!)}`;
      const { data } = await (access
        ? api.post<{ redirect: string }>(`${path}/approve`, { access })
        : api.post<{ redirect: string }>(`${path}/deny`));
      return data.redirect;
    },
  });
