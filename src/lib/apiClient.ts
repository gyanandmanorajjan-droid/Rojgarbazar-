import { auth } from './firebase';
import type { GatewayStatus } from '../shared/types';

export class ApiError extends Error {
  status: number;
  code?: string;
  details?: unknown;

  constructor(message: string, status: number, code?: string, details?: unknown) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

async function getAuthHeaders(): Promise<Record<string, string>> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (auth.currentUser) {
    const token = await auth.currentUser.getIdToken();
    headers.Authorization = `Bearer ${token}`;
  }
  return headers;
}

export async function apiGet<T>(url: string, requireAuth = false): Promise<T> {
  const headers = requireAuth ? await getAuthHeaders() : { 'Content-Type': 'application/json' };
  const res = await fetch(url, { method: 'GET', headers });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new ApiError(body.message || body.error || 'Request failed', res.status, body.error, body);
  }
  return body as T;
}

export async function apiPost<T>(url: string, payload: unknown, requireAuth = true): Promise<T> {
  const headers = requireAuth ? await getAuthHeaders() : { 'Content-Type': 'application/json' };
  const res = await fetch(url, {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new ApiError(body.message || body.error || 'Request failed', res.status, body.error, body);
  }
  return body as T;
}

export function fetchGatewayStatus(): Promise<GatewayStatus> {
  return apiGet<GatewayStatus>('/api/payments/gateway-status', false);
}
