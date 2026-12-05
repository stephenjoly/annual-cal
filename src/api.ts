import type { AuthMeResponse, EntriesResponse, Entry, ImportResultDto, PlanSummaryDto, PlansResponse } from '../shared/calendar';

export type { AuthMeResponse, EntriesResponse, ImportResultDto, PlanSummaryDto, PlansResponse, UserDto } from '../shared/calendar';

export class ApiError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

async function request<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
  let response: Response;
  try {
    response = await fetch(path, {
      method,
      credentials: 'same-origin',
      headers: { Accept: 'application/json', ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  } catch {
    throw new ApiError('Could not reach Annual Cal. Check your connection and try again.', 0);
  }
  if (!response.ok) {
    let message = 'Your request could not be completed. Please try again.';
    try {
      const error: unknown = await response.json();
      if (error && typeof error === 'object') {
        if ('error' in error && typeof error.error === 'string') message = error.error;
        else if ('message' in error && typeof error.message === 'string') message = error.message;
      }
    } catch { /* A proxy may return a non-JSON error page. */ }
    throw new ApiError(message, response.status);
  }
  // Mutation endpoints may return either JSON or an empty 204 response.
  const text = await response.text();
  if (!text) return undefined as T;
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new ApiError('Annual Cal returned an unreadable response. Please try again.', response.status);
  }
}

export const fetchAuthMe = (): Promise<AuthMeResponse> => request('/api/auth/me');
export async function requestMagicLink(email: string): Promise<void> {
  await request('/api/auth/magic-link', 'POST', { email });
}
export async function logout(): Promise<void> { await request('/api/auth/logout', 'POST'); }
export const fetchPlans = (): Promise<PlansResponse> => request('/api/plans');
export const createPlan = (year: number, entries?: Record<string, Entry>): Promise<{ plan: PlanSummaryDto; lastViewedPlanId: string }> =>
  request('/api/plans', 'POST', { year, ...(entries === undefined ? {} : { entries }) });
export const importLocalPlanEntries = (entries: Record<string, Entry>): Promise<ImportResultDto> =>
  request('/api/plans/import', 'POST', { entries });
export const updateLastViewedPlan = (planId: string): Promise<{ lastViewedPlanId: string }> =>
  request('/api/me/last-viewed', 'PATCH', { planId });
export const deletePlan = (year: number): Promise<{ deleted: boolean; nextLastViewedPlanId: string | null }> =>
  request(`/api/plans/${year}`, 'DELETE');
export const fetchPlanEntries = (year: number): Promise<EntriesResponse> => request(`/api/plans/${year}/entries`);
export async function savePlanEntry(year: number, date: string, entry: Entry | null): Promise<void> {
  await request(`/api/plans/${year}/entries/${encodeURIComponent(date)}`, 'PUT', { entry });
}
