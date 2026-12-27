export interface CurrencyOption {
  code: string;
  symbol: string;
  label: string;
}

export const CURRENCY_STORAGE_KEY = '@lifeos/currency_v1';

export const SUPPORTED_CURRENCIES: readonly CurrencyOption[] = [
  { code: 'NGN', symbol: '₦', label: 'Nigerian Naira (₦)' },
  { code: 'USD', symbol: '$', label: 'US Dollar ($)' },
  { code: 'GBP', symbol: '£', label: 'British Pound (£)' },
  { code: 'EUR', symbol: '€', label: 'Euro (€)' },
  { code: 'GHS', symbol: '₵', label: 'Ghanaian Cedi (₵)' },
  { code: 'KES', symbol: 'KSh', label: 'Kenyan Shilling (KSh)' },
  { code: 'ZAR', symbol: 'R', label: 'South African Rand (R)' },
  { code: 'CAD', symbol: 'CA$', label: 'Canadian Dollar (CA$)' },
  { code: 'AUD', symbol: 'A$', label: 'Australian Dollar (A$)' },
  { code: 'INR', symbol: '₹', label: 'Indian Rupee (₹)' },
  { code: 'JPY', symbol: '¥', label: 'Japanese Yen (¥)' },
  { code: 'AED', symbol: 'AED ', label: 'UAE Dirham (AED)' },
  { code: 'BRL', symbol: 'R$', label: 'Brazilian Real (R$)' },
] as const;

export const CURRENCY_SYMBOL_MAP: Record<string, string> = SUPPORTED_CURRENCIES.reduce(
  (acc, item) => {
    acc[item.code] = item.symbol;
    return acc;
  },
  {} as Record<string, string>
);

const TIMEZONE_TO_CURRENCY: Record<string, string> = {
  'Africa/Lagos': 'NGN',
  'Africa/Accra': 'GHS',
  'Africa/Nairobi': 'KES',
  'Africa/Johannesburg': 'ZAR',
  'Europe/London': 'GBP',
  'Europe/Belfast': 'GBP',
  'Europe/Dublin': 'EUR',
  'Europe/Paris': 'EUR',
  'Europe/Berlin': 'EUR',
  'Europe/Madrid': 'EUR',
  'Europe/Rome': 'EUR',
  'Europe/Amsterdam': 'EUR',
  'Europe/Brussels': 'EUR',
  'Europe/Vienna': 'EUR',
  'Europe/Lisbon': 'EUR',
  'Europe/Athens': 'EUR',
  'Europe/Helsinki': 'EUR',
  'America/Toronto': 'CAD',
  'America/Vancouver': 'CAD',
  'America/Montreal': 'CAD',
  'America/Edmonton': 'CAD',
  'Australia/Sydney': 'AUD',
  'Australia/Melbourne': 'AUD',
  'Australia/Brisbane': 'AUD',
  'Australia/Perth': 'AUD',
  'Asia/Kolkata': 'INR',
  'Asia/Calcutta': 'INR',
  'Asia/Tokyo': 'JPY',
  'Asia/Dubai': 'AED',
  'America/Sao_Paulo': 'BRL',
};

const REGION_TO_CURRENCY: Record<string, string> = {
  NG: 'NGN',
  US: 'USD',
  GB: 'GBP',
  UK: 'GBP',
  GH: 'GHS',
  KE: 'KES',
  ZA: 'ZAR',
  CA: 'CAD',
  AU: 'AUD',
  IN: 'INR',
  JP: 'JPY',
  AE: 'AED',
  BR: 'BRL',
  FR: 'EUR',
  DE: 'EUR',
  ES: 'EUR',
  IT: 'EUR',
  NL: 'EUR',
  BE: 'EUR',
  IE: 'EUR',
  PT: 'EUR',
  AT: 'EUR',
  FI: 'EUR',
  GR: 'EUR',
};

let OptionalAsyncStorage: {
  getItem: (key: string) => Promise<string | null>;
  setItem: (key: string, value: string) => Promise<void>;
} | null = null;
try {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const mod = require('@react-native-async-storage/async-storage');
  OptionalAsyncStorage = mod?.default ?? mod ?? null;
} catch {
  OptionalAsyncStorage = null;
}

/**
 * Detects the user's currency from their device timezone and locale.
 * Falls back cleanly to USD in UTC/server/test environments.
 */
export function detectDeviceCurrency(): string {
  try {
    const resolved = Intl.DateTimeFormat().resolvedOptions();
    const tz = resolved?.timeZone || '';
    if (tz && TIMEZONE_TO_CURRENCY[tz]) {
      return TIMEZONE_TO_CURRENCY[tz];
    }
    const locale = resolved?.locale || '';
    const regionMatch = locale.match(/[-_]([A-Z]{2})\b/i);
    if (regionMatch) {
      const region = regionMatch[1].toUpperCase();
      if (REGION_TO_CURRENCY[region]) {
        return REGION_TO_CURRENCY[region];
      }
    }
  } catch {
    // Ignore Intl errors in restricted runtimes
  }
  return 'USD';
}

let activeCurrencyCode: string = detectDeviceCurrency();
const listeners = new Set<(code: string) => void>();

// Hydrate any user-selected override from AsyncStorage
if (OptionalAsyncStorage) {
  OptionalAsyncStorage.getItem(CURRENCY_STORAGE_KEY)
    .then((saved) => {
      if (saved && CURRENCY_SYMBOL_MAP[saved]) {
        activeCurrencyCode = saved;
        listeners.forEach((fn) => fn(saved));
      }
    })
    .catch(() => {});
}

export function getActiveCurrency(): string {
  return activeCurrencyCode;
}

export function getActiveCurrencySymbol(code?: string): string {
  const target = code || activeCurrencyCode;
  return CURRENCY_SYMBOL_MAP[target] || '$';
}

export function setActiveCurrency(code: string): void {
  if (!CURRENCY_SYMBOL_MAP[code]) return;
  activeCurrencyCode = code;
  OptionalAsyncStorage?.setItem(CURRENCY_STORAGE_KEY, code).catch(() => {});
  listeners.forEach((fn) => fn(code));
}

export function subscribeCurrencyChange(listener: (code: string) => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
