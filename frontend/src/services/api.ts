const API_BASE_URL = import.meta.env.VITE_API_BASE_URL ?? 'http://localhost:3101/api/v1';

export type ApiResponse<T> = {
  success: boolean;
  message: string;
  data: T;
};

export class ApiError extends Error {
  constructor(message: string, public fieldErrors: Record<string, string> = {}) {
    super(message);
  }
}

let currentAccessToken: string | null = null;
let refreshRequest: Promise<string | null> | null = null;

export function setAccessToken(token: string | null) {
  currentAccessToken = token;
}

export function accessToken() {
  return currentAccessToken;
}

async function refreshAccessToken() {
  if (!refreshRequest) {
    refreshRequest = fetch(`${API_BASE_URL}/auth/refresh`, {
      method: 'POST',
      credentials: 'include',
    })
      .then(async (response) => {
        const body = await response.json() as ApiResponse<{ accessToken: string }>;
        if (!response.ok) return null;
        setAccessToken(body.data.accessToken);
        return body.data.accessToken;
      })
      .catch(() => null)
      .finally(() => {
        refreshRequest = null;
      });
  }
  return refreshRequest;
}

export async function api<T>(path: string, options: RequestInit = {}, canRefresh = true): Promise<ApiResponse<T>> {
  const headers = new Headers(options.headers);
  const isFormData = typeof FormData !== 'undefined' && options.body instanceof FormData;
  if (options.body && !isFormData && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  const token = accessToken();
  if (token) headers.set('Authorization', `Bearer ${token}`);

  const response = await fetch(`${API_BASE_URL}${path}`, {
    ...options,
    credentials: 'include',
    headers,
  });

  if (response.status === 401 && canRefresh && path !== '/auth/refresh') {
    const refreshedToken = await refreshAccessToken();
    if (refreshedToken) return api<T>(path, options, false);
  }

  const body = await response.json() as { success?: boolean; message?: string; data?: unknown };
  if (!response.ok) {
    const data = body.data as { fieldErrors?: Record<string, string[]> } | null | undefined;
    const errors = data?.fieldErrors ?? {};
    const fieldErrors = Object.fromEntries(
      Object.entries(errors).flatMap(([field, messages]) => messages?.[0] ? [[field, messages[0]]] : []),
    );
    const firstFieldError = Object.values(fieldErrors)[0];
    throw new ApiError(firstFieldError ?? body.message ?? 'Request failed', fieldErrors);
  }
  return body as ApiResponse<T>;
}

export async function downloadFile(path: string, fileName: string, canRefresh = true) {
  const headers = new Headers();
  const token = accessToken();
  if (token) headers.set('Authorization', `Bearer ${token}`);
  const response = await fetch(`${API_BASE_URL}${path}`, { credentials: 'include', headers });
  if (response.status === 401 && canRefresh) {
    const refreshedToken = await refreshAccessToken();
    if (refreshedToken) return downloadFile(path, fileName, false);
  }
  if (!response.ok) {
    const body = await response.json() as Partial<ApiResponse<unknown>>;
    throw new Error(body.message || 'File download failed');
  }
  const url = URL.createObjectURL(await response.blob());
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.click();
  URL.revokeObjectURL(url);
}
