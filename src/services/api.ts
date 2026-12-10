import { CATEGORIES } from '../data/categories';
import type {
  CategoryCount,
  CategorySlug,
  ClaimAttemptSummary,
  ClaimQuestion,
  ClaimSubmitResult,
  CreateItemPayload,
  DashboardData,
  FinderNotification,
  FoundItem,
  MockUser,
} from '../types';

const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL ?? '').replace(/\/$/, '');
const MAX_ATTEMPTS = 3;

interface ApiErrorBody {
  error?: string;
  attempts_remaining?: number;
  locked?: boolean;
}

export class ApiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly body: ApiErrorBody = {}
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

interface BackendItem {
  id: number;
  title: string;
  categorySlug: CategorySlug;
  vagueDescription: string;
  place: string;
  date: string;
  dateDisplay: string;
  status: FoundItem['status'];
}

interface BackendUser {
  id: number;
  identifier: string;
  alias: string;
}

interface BackendChallenge {
  challenge_token: string;
  questions: Array<{
    question_id: number;
    question_text: string;
    question_type: 'MCQ' | 'TEXT';
    options: string[];
  }>;
  max_attempts: number;
  attempts_remaining: number;
  min_seconds_before_submit: number;
}

function mapChallengeQuestions(challenge: BackendChallenge): ClaimQuestion[] {
  return challenge.questions.map((question) => ({
    id: String(question.question_id),
    prompt: question.question_text,
    type: question.question_type,
    options: question.options,
  }));
}

let currentUser: MockUser | null = null;
let categoryCountsCache: CategoryCount[] = CATEGORIES.map((category) => ({
  ...category,
  count: 0,
}));
const authSubscribers = new Set<(user: MockUser | null) => void>();
const itemSubscribers = new Set<() => void>();
const activeChallenges = new Map<
  string,
  { token: string; questionIds: string[]; startedAt: number; minDelayMs: number }
>();

function notifyAuthListeners(): void {
  authSubscribers.forEach((callback) => callback(currentUser));
}

function notifyItemListeners(): void {
  itemSubscribers.forEach((callback) => callback());
}

function mapUser(user: BackendUser): MockUser {
  return {
    id: String(user.id),
    name: user.alias,
    email: user.identifier,
  };
}

function mapItem(item: BackendItem): FoundItem {
  return {
    id: String(item.id),
    title: item.title,
    categorySlug: item.categorySlug,
    vagueDescription: item.vagueDescription,
    place: item.place as FoundItem['place'],
    dateISO: item.date,
    dateDisplay: item.dateDisplay,
    status: item.status,
    finderId: '',
    questions: [],
  };
}

function formatTimestamp(value: number | string | null | undefined): string {
  if (value === null || value === undefined) return '';
  const date = typeof value === 'number' ? new Date(value * 1000) : new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleString('en-GB', {
    day: '2-digit',
    month: 'long',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  const isMutation = !['GET', 'HEAD'].includes((init.method ?? 'GET').toUpperCase());
  if (isMutation) headers.set('X-VQ-Client', 'web');
  if (init.body && !(init.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const response = await fetch(`${API_BASE_URL}/api${path}`, {
    ...init,
    headers,
    credentials: 'include',
  });

  let body: unknown;
  try {
    body = await response.json();
  } catch {
    body = {};
  }

  if (!response.ok) {
    const errorBody =
      typeof body === 'object' && body !== null ? (body as ApiErrorBody) : {};
    throw new ApiError(
      errorBody.error || `Request failed (${response.status}).`,
      response.status,
      errorBody
    );
  }
  return body as T;
}

export function subscribeAuth(callback: (user: MockUser | null) => void): () => void {
  authSubscribers.add(callback);
  return () => authSubscribers.delete(callback);
}

export function subscribeItems(callback: () => void): () => void {
  itemSubscribers.add(callback);
  return () => itemSubscribers.delete(callback);
}

export function getCurrentUser(): MockUser | null {
  return currentUser;
}

export async function initializeSession(): Promise<void> {
  try {
    const result = await request<{ user: BackendUser }>('/me');
    currentUser = mapUser(result.user);
  } catch (error) {
    if (!(error instanceof ApiError) || error.status !== 401) throw error;
    currentUser = null;
  }
  notifyAuthListeners();
}

export async function requestLoginOtp(identifier: string): Promise<{ preview?: string }> {
  const result = await request<{ dev_otp_preview?: string }>('/auth/request-otp', {
    method: 'POST',
    body: JSON.stringify({ identifier }),
  });
  return { preview: result.dev_otp_preview };
}

export async function verifyLoginOtp(identifier: string, otp: string): Promise<MockUser> {
  const result = await request<{ user: BackendUser }>('/auth/verify-otp', {
    method: 'POST',
    body: JSON.stringify({ identifier, otp }),
  });
  currentUser = mapUser(result.user);
  notifyAuthListeners();
  return currentUser;
}

export async function logout(): Promise<void> {
  await request('/auth/logout', { method: 'POST', body: JSON.stringify({}) });
  currentUser = null;
  notifyAuthListeners();
}

export interface GetItemsParams {
  q?: string;
  category?: string;
  place?: string;
}

export async function getItems(params: GetItemsParams = {}): Promise<FoundItem[]> {
  const query = new URLSearchParams();
  if (params.q) query.set('q', params.q);
  if (params.category && params.category !== 'all') query.set('category', params.category);
  if (params.place && params.place !== 'all') query.set('place', params.place);
  const suffix = query.size > 0 ? `?${query.toString()}` : '';
  const result = await request<{ items: BackendItem[] }>(`/items${suffix}`);
  return result.items.map(mapItem);
}

export async function getCategoryCounts(): Promise<CategoryCount[]> {
  const result = await request<{ categories: Array<{ slug: CategorySlug; count: number }> }>(
    '/categories'
  );
  const counts = new Map(result.categories.map((entry) => [entry.slug, entry.count]));
  categoryCountsCache = CATEGORIES.map((category) => ({
    ...category,
    count: counts.get(category.slug) ?? 0,
  }));
  notifyItemListeners();
  return categoryCountsCache.map((category) => ({ ...category }));
}

export function getCategoryCountsSync(): CategoryCount[] {
  return categoryCountsCache.map((category) => ({ ...category }));
}

function refreshCountsAfterMutation(): void {
  void getCategoryCounts().catch((error: unknown) => {
    console.error('The item was saved, but category counts could not be refreshed.', error);
  });
}

export async function getItem(id: string): Promise<FoundItem | null> {
  try {
    const item = await request<BackendItem>(`/items/${encodeURIComponent(id)}`);
    return mapItem(item);
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return null;
    throw error;
  }
}

export async function checkDuplicateReport(
  title: string,
  place: string,
  dateISO: string
): Promise<boolean> {
  const candidates = await getItems({ q: title, place });
  return candidates.some(
    (item) =>
      item.title.trim().toLowerCase() === title.trim().toLowerCase() &&
      item.place === place &&
      item.dateISO === dateISO
  );
}

export async function createItem(payload: CreateItemPayload): Promise<FoundItem> {
  const form = new FormData();
  form.set('title', payload.title);
  form.set('category', payload.categorySlug);
  form.set('place', payload.place);
  form.set('found_date', payload.dateISO);
  form.set('vague_description', payload.vagueDescription);
  form.set(
    'custom_questions',
    JSON.stringify(payload.questions.map(({ question, answer }) => ({ question, answer })))
  );
  payload.photos.forEach((photo) => form.append('photos', photo));

  const result = await request<{ item: BackendItem }>('/items/report', {
    method: 'POST',
    body: form,
  });
  refreshCountsAfterMutation();
  return mapItem(result.item);
}

export interface ClaimChallenge {
  item: FoundItem;
  questions: ClaimQuestion[];
  attemptState: { attemptsUsed: number; locked: boolean; verified: boolean };
}

export async function getQuestions(id: string): Promise<ClaimChallenge | null> {
  const [item, challenge] = await Promise.all([
    getItem(id),
    request<BackendChallenge>(`/items/${encodeURIComponent(id)}/challenge/start`, {
      method: 'POST',
      body: JSON.stringify({}),
    }),
  ]);
  if (!item) return null;

  const questions = mapChallengeQuestions(challenge);
  activeChallenges.set(id, {
    token: challenge.challenge_token,
    questionIds: questions.map((question) => question.id),
    startedAt: Date.now(),
    minDelayMs: challenge.min_seconds_before_submit * 1000,
  });

  return {
    item,
    questions,
    attemptState: {
      attemptsUsed: challenge.max_attempts - challenge.attempts_remaining,
      locked: challenge.attempts_remaining === 0,
      verified: false,
    },
  };
}

export async function submitClaim(id: string, answers: string[]): Promise<ClaimSubmitResult> {
  const challenge = activeChallenges.get(id);
  if (!challenge) throw new Error('Verification challenge expired. Please reload the questions.');

  const waitMs = challenge.minDelayMs - (Date.now() - challenge.startedAt);
  if (waitMs > 0) await new Promise((resolve) => window.setTimeout(resolve, waitMs));

  const answerMap = Object.fromEntries(
    challenge.questionIds.map((questionId, index) => [questionId, answers[index] ?? ''])
  );
  try {
    const result = await request<{
      verified: boolean;
      message: string;
    }>(`/items/${encodeURIComponent(id)}/challenge/verify`, {
      method: 'POST',
      body: JSON.stringify({ challenge_token: challenge.token, answers: answerMap }),
    });
    activeChallenges.delete(id);
    return {
      verified: result.verified,
      attemptsUsed: 0,
      attemptsRemaining: MAX_ATTEMPTS,
      locked: false,
      message: result.message,
    };
  } catch (error) {
    if (error instanceof ApiError && (error.status === 401 || error.status === 423)) {
      if (error.status === 423) {
        activeChallenges.delete(id);
        return {
          verified: false,
          attemptsUsed: MAX_ATTEMPTS,
          attemptsRemaining: 0,
          locked: true,
          message: error.message,
        };
      }
      if (typeof error.body.attempts_remaining !== 'number') throw error;
      activeChallenges.delete(id);
      const attemptsRemaining = error.body.attempts_remaining ?? 0;
      let nextQuestions: ClaimQuestion[] | undefined;
      if (attemptsRemaining > 0) {
        const nextChallenge = await request<BackendChallenge>(
          `/items/${encodeURIComponent(id)}/challenge/start`,
          { method: 'POST', body: JSON.stringify({}) }
        );
        nextQuestions = mapChallengeQuestions(nextChallenge);
        activeChallenges.set(id, {
          token: nextChallenge.challenge_token,
          questionIds: nextQuestions.map((question) => question.id),
          startedAt: Date.now(),
          minDelayMs: nextChallenge.min_seconds_before_submit * 1000,
        });
      }
      return {
        verified: false,
        attemptsUsed: MAX_ATTEMPTS - attemptsRemaining,
        attemptsRemaining,
        locked: Boolean(error.body.locked),
        message: error.message,
        questions: nextQuestions,
      };
    }
    throw error;
  }
}

export async function getDashboard(): Promise<DashboardData> {
  const [reportsResult, claimsResult] = await Promise.all([
    request<{ items: Array<BackendItem & { failedAttempts?: number; createdAt?: number }> }>(
      '/my/items'
    ),
    request<{ items: Array<BackendItem & { failedAttempts?: number; createdAt?: number }> }>(
      '/my/claims'
    ),
  ]);
  const claims: ClaimAttemptSummary[] = claimsResult.items.map((item) => ({
    id: `claim-${item.id}`,
    itemId: String(item.id),
    itemTitle: item.title,
    status: item.status === 'Available' ? 'Failed' : 'Verified',
    failedAttempts: item.failedAttempts ?? 0,
    timestampDisplay: formatTimestamp(item.createdAt),
  }));
  return {
    reports: reportsResult.items.map(mapItem),
    claims,
  };
}

export async function withdrawReport(id: string): Promise<void> {
  await request(`/items/${encodeURIComponent(id)}/withdraw`, {
    method: 'POST',
    body: JSON.stringify({}),
  });
  refreshCountsAfterMutation();
}

export async function getNotifications(): Promise<FinderNotification[]> {
  const result = await request<{
    notifications: Array<{
      id: number;
      itemId: number | null;
      message: string;
      isRead: boolean;
      createdAt: number;
    }>;
  }>('/me');
  return result.notifications.map((notification) => ({
    id: String(notification.id),
    itemId: String(notification.itemId ?? ''),
    message: notification.message,
    timestampDisplay: formatTimestamp(notification.createdAt),
    read: notification.isRead,
  }));
}

export async function markNotificationRead(id: string): Promise<FinderNotification[]> {
  await request('/notifications/read', {
    method: 'POST',
    body: JSON.stringify({ ids: [Number(id)] }),
  });
  return getNotifications();
}

export async function markAllNotificationsRead(): Promise<FinderNotification[]> {
  await request('/notifications/read', {
    method: 'POST',
    body: JSON.stringify({ all: true }),
  });
  return getNotifications();
}
