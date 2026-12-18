import { Capacitor } from '@capacitor/core';
export const API_BASE = import.meta.env.VITE_API_URL?.replace(/\/$/, '') || '';
const TOKEN_KEY = 'aftertake.session.v1';
export const getToken = () => localStorage.getItem(TOKEN_KEY);
export const setToken = (token: string) => localStorage.setItem(TOKEN_KEY, token);
export const clearToken = () => localStorage.removeItem(TOKEN_KEY);
export const mediaUrl = (url: string) => url.startsWith('/') ? `${API_BASE}${url}` : url;
export async function musicApi<T>(path: string, options: RequestInit = {}): Promise<T> {
  if (Capacitor.isNativePlatform() && !API_BASE) throw new Error('Set up the mobile app’s server before using Aftertake.');
  const headers = new Headers(options.headers);
  if (options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', options.body instanceof Blob ? options.body.type : 'application/json');
  }
  const token = getToken();
  if (token) headers.set('Authorization', `Bearer ${token}`);
  let response: Response;
  try { response = await fetch(`${API_BASE}${path}`, { ...options, headers }); }
  catch { throw new Error('Can’t reach the studio. Check your connection and try again.'); }
  const result = await response.json().catch(() => ({}));
  if (!response.ok) { if(response.status === 401 && token && !path.startsWith('/api/auth/')) { clearToken(); window.dispatchEvent(new Event('aftertake-session-expired')); } const error = new Error(result.error || 'Couldn’t complete that action. Please try again.'); Object.assign(error, { status: response.status }); throw error; }
  return result as T;
}

/** Private evidence is fetched with authorization, never with a token in the URL. */
export async function musicBlob(path: string): Promise<Blob> {
  if (Capacitor.isNativePlatform() && !API_BASE) throw new Error('Set up the mobile app’s server before using Aftertake.');
  if (!path.startsWith('/api/moderation/copyright-notices/')) throw new Error('Invalid audio reference.');
  const token = getToken();
  const headers = new Headers();
  if (token) headers.set('Authorization', `Bearer ${token}`);
  let response: Response;
  try { response = await fetch(`${API_BASE}${path}`, { headers, cache: 'no-store' }); }
  catch { throw new Error('Couldn’t load the audio evidence. Check your connection and try again.'); }
  if (!response.ok) {
    const result = await response.json().catch(() => ({}));
    if (response.status === 401 && token) { clearToken(); window.dispatchEvent(new Event('aftertake-session-expired')); }
    throw Object.assign(new Error(result.error || 'Audio evidence is unavailable.'), { status: response.status });
  }
  return response.blob();
}

/** Downloads use the same authenticated API as requests; tokens never enter URLs. */
export async function downloadMusicFile(path: string, fallbackName: string): Promise<void> {
  if (Capacitor.isNativePlatform() && !API_BASE) throw new Error('Set up the mobile app’s server before using Aftertake.');
  const headers = new Headers();
  const token = getToken();
  if (token) headers.set('Authorization', `Bearer ${token}`);
  let response: Response;
  try { response = await fetch(`${API_BASE}${path}`, { headers }); }
  catch { throw new Error('Couldn’t download the file. Check your connection and try again.'); }
  if (!response.ok) {
    const result = await response.json().catch(() => ({}));
    if (response.status === 401 && token) { clearToken(); window.dispatchEvent(new Event('aftertake-session-expired')); }
    throw new Error(result.error || 'Can’t download this file. Check your download permission.');
  }
  const disposition = response.headers.get('Content-Disposition') || '';
  let filename = fallbackName;
  const encodedName = /filename\*=UTF-8''([^;]+)/i.exec(disposition)?.[1];
  if (encodedName) { try { filename = decodeURIComponent(encodedName); } catch { /* Use the safe fallback. */ } }
  saveDownloadBlob(await response.blob(), filename);
}

export function saveDownloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '-').slice(0, 180) || 'aftertake-download';
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  // Safari may consume the URL after the click handler has returned.
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
