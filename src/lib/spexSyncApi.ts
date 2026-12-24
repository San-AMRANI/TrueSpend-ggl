import { getApiUrl } from './capacitorBridge';
import {
  sanitizeConversationForCloudUpload,
  type CloudConversationRecord,
  type CloudTombstoneRecord,
  type SpexSyncConversation,
} from '../features/intelligence/domain/spexSyncEngine';

export interface CloudSpexSyncPullResponse {
  conversations: CloudConversationRecord[];
  tombstones: CloudTombstoneRecord[];
  serverTime: number;
  encryptedAtRest: boolean;
}

export interface CloudSpexSyncPushResponse {
  conversation: CloudConversationRecord;
  serverTime: number;
  encryptedAtRest: boolean;
}

export interface CloudSpexSyncRemoveResponse {
  conversationId: string;
  deletedAt: number;
  removed: boolean;
}

export async function fetchCloudSpexConversations(
  token: string,
  sinceMs?: number
): Promise<CloudSpexSyncPullResponse> {
  const qs = typeof sinceMs === 'number' && sinceMs > 0 ? `?since=${Math.floor(sinceMs)}` : '';
  const response = await fetch(getApiUrl(`/api/chat/conversations${qs}`), {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${token}`,
    },
  });

  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    throw new Error(body?.error || `Cloud sync pull failed (${response.status})`);
  }

  return response.json();
}

export async function pushCloudSpexConversation(
  token: string,
  conversation: SpexSyncConversation
): Promise<CloudSpexSyncPushResponse> {
  const payload = sanitizeConversationForCloudUpload(conversation);
  const response = await fetch(
    getApiUrl(`/api/chat/conversations/${encodeURIComponent(payload.id)}`),
    {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(payload),
    }
  );

  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    throw new Error(body?.error || `Cloud sync upload failed (${response.status})`);
  }

  return response.json();
}

export async function removeCloudSpexConversation(
  token: string,
  conversationId: string
): Promise<CloudSpexSyncRemoveResponse> {
  const response = await fetch(
    getApiUrl(`/api/chat/conversations/${encodeURIComponent(conversationId)}`),
    {
      method: 'DELETE',
      headers: {
        Authorization: `Bearer ${token}`,
      },
    }
  );

  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    throw new Error(body?.error || `Cloud unsync failed (${response.status})`);
  }

  return response.json();
}
