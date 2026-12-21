import { CountryCode } from '../types';

export interface CountryCurrencyConfig {
  country: CountryCode;
  currency: string;
  rateFromUgx: number;
  decimals: number;
  paymentMethods: string[];
  cashOutMethods: string[];
  phonePlaceholder: string;
}

export const COUNTRY_CONFIGS: Record<CountryCode, CountryCurrencyConfig> = {
  Uganda: {
    country: 'Uganda',
    currency: 'UGX',
    rateFromUgx: 1,
    decimals: 0,
    paymentMethods: ['MTN MoMo', 'Airtel Money', 'Card'],
    cashOutMethods: ['MTN MoMo', 'Airtel Money'],
    phonePlaceholder: '+256 770 100 200',
  },
  Kenya: {
    country: 'Kenya',
    currency: 'KSH',
    rateFromUgx: 0.035,
    decimals: 0,
    paymentMethods: ['M-Pesa', 'Card'],
    cashOutMethods: ['M-Pesa', 'Airtel Money'],
    phonePlaceholder: '+254 712 345 678',
  },
  Tanzania: {
    country: 'Tanzania',
    currency: 'TZS',
    rateFromUgx: 0.72,
    decimals: 0,
    paymentMethods: ['M-Pesa', 'Airtel Money', 'Tigo Pesa', 'Card'],
    cashOutMethods: ['M-Pesa', 'Airtel Money', 'Tigo Pesa'],
    phonePlaceholder: '+255 754 123 456',
  },
  Rwanda: {
    country: 'Rwanda',
    currency: 'RWF',
    rateFromUgx: 0.37,
    decimals: 0,
    paymentMethods: ['MTN MoMo', 'Airtel Money', 'Card'],
    cashOutMethods: ['MTN MoMo', 'Airtel Money'],
    phonePlaceholder: '+250 788 123 456',
  },
  Nigeria: {
    country: 'Nigeria',
    currency: 'NGN',
    rateFromUgx: 0.42,
    decimals: 0,
    paymentMethods: ['Bank Transfer', 'Card', 'OPay'],
    cashOutMethods: ['Bank Transfer'],
    phonePlaceholder: '0123456789 (Account / OPay Phone)',
  },
  Ghana: {
    country: 'Ghana',
    currency: 'GHS',
    rateFromUgx: 0.0042,
    decimals: 2,
    paymentMethods: ['MTN MoMo', 'Card'],
    cashOutMethods: ['MTN MoMo', 'Airtel Money'],
    phonePlaceholder: '+233 24 123 4567',
  },
  'South Africa': {
    country: 'South Africa',
    currency: 'ZAR',
    rateFromUgx: 0.005,
    decimals: 2,
    paymentMethods: ['Card', 'MTN MoMo'],
    cashOutMethods: ['Bank / Card', 'MTN MoMo'],
    phonePlaceholder: '+27 82 123 4567',
  },
  UK: {
    country: 'UK',
    currency: 'GBP',
    rateFromUgx: 0.00022,
    decimals: 2,
    paymentMethods: ['Card'],
    cashOutMethods: ['Bank / Card'],
    phonePlaceholder: 'Account or Card Number',
  },
  USA: {
    country: 'USA',
    currency: 'USD',
    rateFromUgx: 0.00028,
    decimals: 2,
    paymentMethods: ['Card'],
    cashOutMethods: ['Bank / Card'],
    phonePlaceholder: 'Bank Account or Card Number',
  },
};

export const COUNTRY_FLAGS: Record<CountryCode, string> = {
  Uganda: '🇺🇬',
  Kenya: '🇰🇪',
  Tanzania: '🇹🇿',
  Rwanda: '🇷🇼',
  Nigeria: '🇳🇬',
  Ghana: '🇬🇭',
  'South Africa': '🇿🇦',
  UK: '🇬🇧',
  USA: '🇺🇸',
};

export function getCountryFlag(country?: CountryCode | string): string {
  if (country && country in COUNTRY_FLAGS) {
    return COUNTRY_FLAGS[country as CountryCode];
  }
  return '🇺🇬';
}

export const COUNTRIES: CountryCode[] = [
  'Uganda',
  'Kenya',
  'Tanzania',
  'Rwanda',
  'Nigeria',
  'Ghana',
  'South Africa',
  'UK',
  'USA',
];

export function getCountryConfig(country?: CountryCode): CountryCurrencyConfig {
  if (country && COUNTRY_CONFIGS[country]) {
    return COUNTRY_CONFIGS[country];
  }
  return COUNTRY_CONFIGS.Uganda;
}

export function convertUgxAmount(ugxAmount: number, country?: CountryCode): number {
  const cfg = getCountryConfig(country);
  const raw = ugxAmount * cfg.rateFromUgx;
  if (cfg.decimals === 0) {
    return Math.round(raw);
  }
  return Number(raw.toFixed(cfg.decimals));
}

export function localAmountToUgx(localAmount: number, country?: CountryCode): number {
  const cfg = getCountryConfig(country);
  return Math.round(localAmount / cfg.rateFromUgx);
}

export function formatMoneyFromUgx(ugxAmount: number, country?: CountryCode): string {
  const cfg = getCountryConfig(country);
  const converted = convertUgxAmount(ugxAmount, country);
  const formattedNumber = converted.toLocaleString(undefined, {
    minimumFractionDigits: cfg.decimals,
    maximumFractionDigits: cfg.decimals,
  });
  return `${formattedNumber} ${cfg.currency}`;
}

export function formatLocalMoney(localAmount: number, country?: CountryCode): string {
  const cfg = getCountryConfig(country);
  const formattedNumber = localAmount.toLocaleString(undefined, {
    minimumFractionDigits: cfg.decimals,
    maximumFractionDigits: cfg.decimals,
  });
  return `${formattedNumber} ${cfg.currency}`;
}
