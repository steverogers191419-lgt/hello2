import type { CampusPlace, CategoryInfo } from '../types';

export const CAMPUS_PLACES: CampusPlace[] = [
  'Library',
  'Canteen',
  'College Campus',
  'Hostel Block A',
  'Sports Ground',
  'Parking',
];

export const CATEGORIES: CategoryInfo[] = [
  {
    slug: 'electronics',
    name: 'Electronics',
    description: 'Phones, earbuds, headphones, chargers, and calculators',
    gradient: 'from-[#4F7CFF] to-[#38BDF8]',
    accentHex: '#4F7CFF',
  },
  {
    slug: 'wallets',
    name: 'Wallets',
    description: 'Leather bifolds, cardholders, and zipped coin pouches',
    gradient: 'from-[#8B5CF6] to-[#4F7CFF]',
    accentHex: '#8B5CF6',
  },
  {
    slug: 'bags',
    name: 'Bags',
    description: 'Backpacks, laptop sleeves, totes, and gym duffels',
    gradient: 'from-[#0EA5E9] to-[#2ECC71]',
    accentHex: '#0EA5E9',
  },
  {
    slug: 'documents',
    name: 'Documents',
    description: 'Campus ID cards, lanyards, notebooks, and folders',
    gradient: 'from-[#5EEAD4] to-[#4F7CFF]',
    accentHex: '#5EEAD4',
  },
  {
    slug: 'keys',
    name: 'Keys',
    description: 'Room keys, bike locks, fobs, and tagged keychains',
    gradient: 'from-[#F59E0B] to-[#FF6B6B]',
    accentHex: '#F59E0B',
  },
  {
    slug: 'accessories',
    name: 'Accessories',
    description: 'Water bottles, umbrellas, glasses, and watches',
    gradient: 'from-[#2ECC71] to-[#5EEAD4]',
    accentHex: '#2ECC71',
  },
];

export function isValidCategorySlug(value: string): boolean {
  return CATEGORIES.some((c) => c.slug === value);
}

export function isValidCampusPlace(value: string): boolean {
  return CAMPUS_PLACES.includes(value as CampusPlace);
}
