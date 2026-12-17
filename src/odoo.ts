/*
 * Client for the Stilla module of the Odoo ERP (erp.biinome.app).
 * The app's own domain forwards /stilla/* to Odoo, so requests are same-origin and
 * the Odoo session cookie does the login: no key lives in the browser.
 */

/** On when the app is built for the Odoo backend; without it, boards stay in this browser. */
export const odooOn = import.meta.env.VITE_BACKEND === 'odoo';

export type User = { id: number; name: string; email: string };

export class ApiError extends Error {
  status: number;
  data: Record<string, unknown>;
  constructor(message: string, status: number, data: Record<string, unknown> = {}) { super(message); this.status = status; this.data = data; }
}

/** Fired when Odoo answers that the session has ended, so the app can show the login page. */
export const SESSION_LOST = 'stilla-session-lost';

async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch('/stilla/api' + path, { credentials: 'same-origin', ...init });
  const data = await res.json().catch(() => ({ error: `Erreur ${res.status}` }));
  if (!res.ok) {
    if (res.status === 401 && path !== '/login' && path !== '/password') dispatchEvent(new Event(SESSION_LOST));
    throw new ApiError(data.error || `Erreur ${res.status}`, res.status, data);
  }
  return data as T;
}

export const get = <T>(path: string) => call<T>(path);

export const post = <T>(path: string, body: unknown = {}) =>
  call<T>(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

export async function upload(file: Blob): Promise<string> {
  const form = new FormData();
  const ext = (file.type.split('/')[1] || 'jpg').replace('jpeg', 'jpg');
  form.append('file', file, `photo.${ext}`);
  // The X-Stilla header proves the request comes from the app itself.
  const { id } = await call<{ id: string }>('/photos', { method: 'POST', headers: { 'X-Stilla': '1' }, body: form });
  return id;
}

/** Whoever is signed in (null for a client on a share link). */
export let me: User | null = null;
const keep = <T extends { user: User | null }>(r: T) => { me = r.user; return r; };

export const session = () => get<{ user: User | null; signup_open: boolean }>('/session').then(keep);
export const login = (email: string, password: string) => post<{ user: User }>('/login', { email, password }).then(keep);
export const signup = (email: string, password: string, name: string) => post<{ user: User }>('/signup', { email, password, name }).then(keep);
export const resetPassword = (email: string) => post<{ ok: true }>('/reset', { email });
export const changePassword = (old_password: string, password: string) => post<{ user: User }>('/password', { old_password, password });
export const logout = () => post<{ ok: true }>('/logout');
