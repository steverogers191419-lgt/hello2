export type CategorySlug =
  | 'electronics'
  | 'wallets'
  | 'bags'
  | 'documents'
  | 'keys'
  | 'accessories';

export type ItemStatus = 'Available' | 'Claim in progress' | 'Returned';

export type CampusPlace =
  | 'Library'
  | 'Canteen'
  | 'College Campus'
  | 'Hostel Block A'
  | 'Sports Ground'
  | 'Parking';

export interface CategoryInfo {
  slug: CategorySlug;
  name: string;
  description: string;
  gradient: string;
  accentHex: string;
}

export interface CategoryCount extends CategoryInfo {
  count: number;
}

export interface FoundItem {
  id: string;
  title: string;
  categorySlug: CategorySlug;
  vagueDescription: string;
  place: CampusPlace;
  dateISO: string;
  dateDisplay: string;
  status: ItemStatus;
  finderId: string;
  questions: string[];
}

export interface CreateItemPayload {
  title: string;
  categorySlug: CategorySlug;
  place: CampusPlace;
  dateISO: string;
  vagueDescription: string;
  questions: Array<{
    question: string;
    answer: string;
  }>;
  photos: File[];
}

export interface ClaimQuestion {
  id: string;
  prompt: string;
  type: 'MCQ' | 'TEXT';
  options: string[];
}

export interface ClaimAttemptSummary {
  id: string;
  itemId: string;
  itemTitle: string;
  status: 'Verified' | 'Failed';
  failedAttempts: number;
  timestampDisplay: string;
}

export interface FinderNotification {
  id: string;
  itemId: string;
  message: string;
  timestampDisplay: string;
  read: boolean;
}

export interface DashboardData {
  reports: FoundItem[];
  claims: ClaimAttemptSummary[];
}

export interface ClaimSubmitResult {
  verified: boolean;
  attemptsUsed: number;
  attemptsRemaining: number;
  locked: boolean;
  message: string;
  questions?: ClaimQuestion[];
}

export interface MockUser {
  id: string;
  name: string;
  email: string;
}
