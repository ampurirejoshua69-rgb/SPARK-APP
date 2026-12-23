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

export interface WorldCountryInfo {
  name: string;
  dialCode: string;
  flag: string;
  iso2: string;
}

export const WORLD_COUNTRIES: WorldCountryInfo[] = [
  { name: 'Afghanistan', dialCode: '+93', flag: '🇦🇫', iso2: 'AF' },
  { name: 'Albania', dialCode: '+355', flag: '🇦🇱', iso2: 'AL' },
  { name: 'Algeria', dialCode: '+213', flag: '🇩🇿', iso2: 'DZ' },
  { name: 'Andorra', dialCode: '+376', flag: '🇦🇩', iso2: 'AD' },
  { name: 'Angola', dialCode: '+244', flag: '🇦🇴', iso2: 'AO' },
  { name: 'Antigua and Barbuda', dialCode: '+1-268', flag: '🇦🇬', iso2: 'AG' },
  { name: 'Argentina', dialCode: '+54', flag: '🇦🇷', iso2: 'AR' },
  { name: 'Armenia', dialCode: '+374', flag: '🇦🇲', iso2: 'AM' },
  { name: 'Australia', dialCode: '+61', flag: '🇦🇺', iso2: 'AU' },
  { name: 'Austria', dialCode: '+43', flag: '🇦🇹', iso2: 'AT' },
  { name: 'Azerbaijan', dialCode: '+994', flag: '🇦🇿', iso2: 'AZ' },
  { name: 'Bahamas', dialCode: '+1-242', flag: '🇧🇸', iso2: 'BS' },
  { name: 'Bahrain', dialCode: '+973', flag: '🇧🇭', iso2: 'BH' },
  { name: 'Bangladesh', dialCode: '+880', flag: '🇧🇩', iso2: 'BD' },
  { name: 'Barbados', dialCode: '+1-246', flag: '🇧🇧', iso2: 'BB' },
  { name: 'Belarus', dialCode: '+375', flag: '🇧🇾', iso2: 'BY' },
  { name: 'Belgium', dialCode: '+32', flag: '🇧🇪', iso2: 'BE' },
  { name: 'Belize', dialCode: '+501', flag: '🇧🇿', iso2: 'BZ' },
  { name: 'Benin', dialCode: '+229', flag: '🇧🇯', iso2: 'BJ' },
  { name: 'Bhutan', dialCode: '+975', flag: '🇧🇹', iso2: 'BT' },
  { name: 'Bolivia', dialCode: '+591', flag: '🇧🇴', iso2: 'BO' },
  { name: 'Bosnia and Herzegovina', dialCode: '+387', flag: '🇧🇦', iso2: 'BA' },
  { name: 'Botswana', dialCode: '+267', flag: '🇧🇼', iso2: 'BW' },
  { name: 'Brazil', dialCode: '+55', flag: '🇧🇷', iso2: 'BR' },
  { name: 'Brunei', dialCode: '+673', flag: '🇧🇳', iso2: 'BN' },
  { name: 'Bulgaria', dialCode: '+359', flag: '🇧🇬', iso2: 'BG' },
  { name: 'Burkina Faso', dialCode: '+226', flag: '🇧🇫', iso2: 'BF' },
  { name: 'Burundi', dialCode: '+257', flag: '🇧🇮', iso2: 'BI' },
  { name: 'Cabo Verde', dialCode: '+238', flag: '🇨🇻', iso2: 'CV' },
  { name: 'Cambodia', dialCode: '+855', flag: '🇰🇭', iso2: 'KH' },
  { name: 'Cameroon', dialCode: '+237', flag: '🇨🇲', iso2: 'CM' },
  { name: 'Canada', dialCode: '+1', flag: '🇨🇦', iso2: 'CA' },
  { name: 'Central African Republic', dialCode: '+236', flag: '🇨🇫', iso2: 'CF' },
  { name: 'Chad', dialCode: '+235', flag: '🇹🇩', iso2: 'TD' },
  { name: 'Chile', dialCode: '+56', flag: '🇨🇱', iso2: 'CL' },
  { name: 'China', dialCode: '+86', flag: '🇨🇳', iso2: 'CN' },
  { name: 'Colombia', dialCode: '+57', flag: '🇨🇴', iso2: 'CO' },
  { name: 'Comoros', dialCode: '+269', flag: '🇰🇲', iso2: 'KM' },
  { name: 'Congo (Brazzaville)', dialCode: '+242', flag: '🇨🇬', iso2: 'CG' },
  { name: 'Congo (DRC)', dialCode: '+243', flag: '🇨🇩', iso2: 'CD' },
  { name: 'Costa Rica', dialCode: '+506', flag: '🇨🇷', iso2: 'CR' },
  { name: "Cote d'Ivoire", dialCode: '+225', flag: '🇨🇮', iso2: 'CI' },
  { name: 'Croatia', dialCode: '+385', flag: '🇭🇷', iso2: 'HR' },
  { name: 'Cuba', dialCode: '+53', flag: '🇨🇺', iso2: 'CU' },
  { name: 'Cyprus', dialCode: '+357', flag: '🇨🇾', iso2: 'CY' },
  { name: 'Czechia', dialCode: '+420', flag: '🇨🇿', iso2: 'CZ' },
  { name: 'Denmark', dialCode: '+45', flag: '🇩🇰', iso2: 'DK' },
  { name: 'Djibouti', dialCode: '+253', flag: '🇩🇯', iso2: 'DJ' },
  { name: 'Dominica', dialCode: '+1-767', flag: '🇩🇲', iso2: 'DM' },
  { name: 'Dominican Republic', dialCode: '+1-809', flag: '🇩🇴', iso2: 'DO' },
  { name: 'Ecuador', dialCode: '+593', flag: '🇪🇨', iso2: 'EC' },
  { name: 'Egypt', dialCode: '+20', flag: '🇪🇬', iso2: 'EG' },
  { name: 'El Salvador', dialCode: '+503', flag: '🇸🇻', iso2: 'SV' },
  { name: 'Equatorial Guinea', dialCode: '+240', flag: '🇬🇶', iso2: 'GQ' },
  { name: 'Eritrea', dialCode: '+291', flag: '🇪🇷', iso2: 'ER' },
  { name: 'Estonia', dialCode: '+372', flag: '🇪🇪', iso2: 'EE' },
  { name: 'Eswatini', dialCode: '+268', flag: '🇸🇿', iso2: 'SZ' },
  { name: 'Ethiopia', dialCode: '+251', flag: '🇪🇹', iso2: 'ET' },
  { name: 'Fiji', dialCode: '+679', flag: '🇫🇯', iso2: 'FJ' },
  { name: 'Finland', dialCode: '+358', flag: '🇫🇮', iso2: 'FI' },
  { name: 'France', dialCode: '+33', flag: '🇫🇷', iso2: 'FR' },
  { name: 'Gabon', dialCode: '+241', flag: '🇬🇦', iso2: 'GA' },
  { name: 'Gambia', dialCode: '+220', flag: '🇬🇲', iso2: 'GM' },
  { name: 'Georgia', dialCode: '+995', flag: '🇬🇪', iso2: 'GE' },
  { name: 'Germany', dialCode: '+49', flag: '🇩🇪', iso2: 'DE' },
  { name: 'Ghana', dialCode: '+233', flag: '🇬🇭', iso2: 'GH' },
  { name: 'Greece', dialCode: '+30', flag: '🇬🇷', iso2: 'GR' },
  { name: 'Grenada', dialCode: '+1-473', flag: '🇬🇩', iso2: 'GD' },
  { name: 'Guatemala', dialCode: '+502', flag: '🇬🇹', iso2: 'GT' },
  { name: 'Guinea', dialCode: '+224', flag: '🇬🇳', iso2: 'GN' },
  { name: 'Guinea-Bissau', dialCode: '+245', flag: '🇬🇼', iso2: 'GW' },
  { name: 'Guyana', dialCode: '+592', flag: '🇬🇾', iso2: 'GY' },
  { name: 'Haiti', dialCode: '+509', flag: '🇭🇹', iso2: 'HT' },
  { name: 'Honduras', dialCode: '+504', flag: '🇭🇳', iso2: 'HN' },
  { name: 'Hungary', dialCode: '+36', flag: '🇭🇺', iso2: 'HU' },
  { name: 'Iceland', dialCode: '+354', flag: '🇮🇸', iso2: 'IS' },
  { name: 'India', dialCode: '+91', flag: '🇮🇳', iso2: 'IN' },
  { name: 'Indonesia', dialCode: '+62', flag: '🇮🇩', iso2: 'ID' },
  { name: 'Iran', dialCode: '+98', flag: '🇮🇷', iso2: 'IR' },
  { name: 'Iraq', dialCode: '+964', flag: '🇮🇶', iso2: 'IQ' },
  { name: 'Ireland', dialCode: '+353', flag: '🇮🇪', iso2: 'IE' },
  { name: 'Israel', dialCode: '+972', flag: '🇮🇱', iso2: 'IL' },
  { name: 'Italy', dialCode: '+39', flag: '🇮🇹', iso2: 'IT' },
  { name: 'Jamaica', dialCode: '+1-876', flag: '🇯🇲', iso2: 'JM' },
  { name: 'Japan', dialCode: '+81', flag: '🇯🇵', iso2: 'JP' },
  { name: 'Jordan', dialCode: '+962', flag: '🇯🇴', iso2: 'JO' },
  { name: 'Kazakhstan', dialCode: '+7', flag: '🇰🇿', iso2: 'KZ' },
  { name: 'Kenya', dialCode: '+254', flag: '🇰🇪', iso2: 'KE' },
  { name: 'Kiribati', dialCode: '+686', flag: '🇰🇮', iso2: 'KI' },
  { name: 'Kuwait', dialCode: '+965', flag: '🇰🇼', iso2: 'KW' },
  { name: 'Kyrgyzstan', dialCode: '+996', flag: '🇰🇬', iso2: 'KG' },
  { name: 'Laos', dialCode: '+856', flag: '🇱🇦', iso2: 'LA' },
  { name: 'Latvia', dialCode: '+371', flag: '🇱🇻', iso2: 'LV' },
  { name: 'Lebanon', dialCode: '+961', flag: '🇱🇧', iso2: 'LB' },
  { name: 'Lesotho', dialCode: '+266', flag: '🇱🇸', iso2: 'LS' },
  { name: 'Liberia', dialCode: '+231', flag: '🇱🇷', iso2: 'LR' },
  { name: 'Libya', dialCode: '+218', flag: '🇱🇾', iso2: 'LY' },
  { name: 'Liechtenstein', dialCode: '+423', flag: '🇱🇮', iso2: 'LI' },
  { name: 'Lithuania', dialCode: '+370', flag: '🇱🇹', iso2: 'LT' },
  { name: 'Luxembourg', dialCode: '+352', flag: '🇱🇺', iso2: 'LU' },
  { name: 'Madagascar', dialCode: '+261', flag: '🇲🇬', iso2: 'MG' },
  { name: 'Malawi', dialCode: '+265', flag: '🇲🇼', iso2: 'MW' },
  { name: 'Malaysia', dialCode: '+60', flag: '🇲🇾', iso2: 'MY' },
  { name: 'Maldives', dialCode: '+960', flag: '🇲🇻', iso2: 'MV' },
  { name: 'Mali', dialCode: '+223', flag: '🇲🇱', iso2: 'ML' },
  { name: 'Malta', dialCode: '+356', flag: '🇲🇹', iso2: 'MT' },
  { name: 'Marshall Islands', dialCode: '+692', flag: '🇲🇭', iso2: 'MH' },
  { name: 'Mauritania', dialCode: '+222', flag: '🇲🇷', iso2: 'MR' },
  { name: 'Mauritius', dialCode: '+230', flag: '🇲🇺', iso2: 'MU' },
  { name: 'Mexico', dialCode: '+52', flag: '🇲🇽', iso2: 'MX' },
  { name: 'Micronesia', dialCode: '+691', flag: '🇫🇲', iso2: 'FM' },
  { name: 'Moldova', dialCode: '+373', flag: '🇲🇩', iso2: 'MD' },
  { name: 'Monaco', dialCode: '+377', flag: '🇲🇨', iso2: 'MC' },
  { name: 'Mongolia', dialCode: '+976', flag: '🇲🇳', iso2: 'MN' },
  { name: 'Montenegro', dialCode: '+382', flag: '🇲🇪', iso2: 'ME' },
  { name: 'Morocco', dialCode: '+212', flag: '🇲🇦', iso2: 'MA' },
  { name: 'Mozambique', dialCode: '+258', flag: '🇲🇿', iso2: 'MZ' },
  { name: 'Myanmar', dialCode: '+95', flag: '🇲🇲', iso2: 'MM' },
  { name: 'Namibia', dialCode: '+264', flag: '🇳🇦', iso2: 'NA' },
  { name: 'Nauru', dialCode: '+674', flag: '🇳🇷', iso2: 'NR' },
  { name: 'Nepal', dialCode: '+977', flag: '🇳🇵', iso2: 'NP' },
  { name: 'Netherlands', dialCode: '+31', flag: '🇳🇱', iso2: 'NL' },
  { name: 'New Zealand', dialCode: '+64', flag: '🇳🇿', iso2: 'NZ' },
  { name: 'Nicaragua', dialCode: '+505', flag: '🇳🇮', iso2: 'NI' },
  { name: 'Niger', dialCode: '+227', flag: '🇳🇪', iso2: 'NE' },
  { name: 'Nigeria', dialCode: '+234', flag: '🇳🇬', iso2: 'NG' },
  { name: 'North Korea', dialCode: '+850', flag: '🇰🇵', iso2: 'KP' },
  { name: 'North Macedonia', dialCode: '+389', flag: '🇲🇰', iso2: 'MK' },
  { name: 'Norway', dialCode: '+47', flag: '🇳🇴', iso2: 'NO' },
  { name: 'Oman', dialCode: '+968', flag: '🇴🇲', iso2: 'OM' },
  { name: 'Pakistan', dialCode: '+92', flag: '🇵🇰', iso2: 'PK' },
  { name: 'Palau', dialCode: '+680', flag: '🇵🇼', iso2: 'PW' },
  { name: 'Palestine', dialCode: '+970', flag: '🇵🇸', iso2: 'PS' },
  { name: 'Panama', dialCode: '+507', flag: '🇵🇦', iso2: 'PA' },
  { name: 'Papua New Guinea', dialCode: '+675', flag: '🇵🇬', iso2: 'PG' },
  { name: 'Paraguay', dialCode: '+595', flag: '🇵🇾', iso2: 'PY' },
  { name: 'Peru', dialCode: '+51', flag: '🇵🇪', iso2: 'PE' },
  { name: 'Philippines', dialCode: '+63', flag: '🇵🇭', iso2: 'PH' },
  { name: 'Poland', dialCode: '+48', flag: '🇵🇱', iso2: 'PL' },
  { name: 'Portugal', dialCode: '+351', flag: '🇵🇹', iso2: 'PT' },
  { name: 'Qatar', dialCode: '+974', flag: '🇶🇦', iso2: 'QA' },
  { name: 'Romania', dialCode: '+40', flag: '🇷🇴', iso2: 'RO' },
  { name: 'Russia', dialCode: '+7', flag: '🇷🇺', iso2: 'RU' },
  { name: 'Rwanda', dialCode: '+250', flag: '🇷🇼', iso2: 'RW' },
  { name: 'Saint Kitts and Nevis', dialCode: '+1-869', flag: '🇰🇳', iso2: 'KN' },
  { name: 'Saint Lucia', dialCode: '+1-758', flag: '🇱🇨', iso2: 'LC' },
  { name: 'Saint Vincent and the Grenadines', dialCode: '+1-784', flag: '🇻🇨', iso2: 'VC' },
  { name: 'Samoa', dialCode: '+685', flag: '🇼🇸', iso2: 'WS' },
  { name: 'San Marino', dialCode: '+378', flag: '🇸🇲', iso2: 'SM' },
  { name: 'Sao Tome and Principe', dialCode: '+239', flag: '🇸🇹', iso2: 'ST' },
  { name: 'Saudi Arabia', dialCode: '+966', flag: '🇸🇦', iso2: 'SA' },
  { name: 'Senegal', dialCode: '+221', flag: '🇸🇳', iso2: 'SN' },
  { name: 'Serbia', dialCode: '+381', flag: '🇷🇸', iso2: 'RS' },
  { name: 'Seychelles', dialCode: '+248', flag: '🇸🇨', iso2: 'SC' },
  { name: 'Sierra Leone', dialCode: '+232', flag: '🇸🇱', iso2: 'SL' },
  { name: 'Singapore', dialCode: '+65', flag: '🇸🇬', iso2: 'SG' },
  { name: 'Slovakia', dialCode: '+421', flag: '🇸🇰', iso2: 'SK' },
  { name: 'Slovenia', dialCode: '+386', flag: '🇸🇮', iso2: 'SI' },
  { name: 'Solomon Islands', dialCode: '+677', flag: '🇸🇧', iso2: 'SB' },
  { name: 'Somalia', dialCode: '+252', flag: '🇸🇴', iso2: 'SO' },
  { name: 'South Africa', dialCode: '+27', flag: '🇿🇦', iso2: 'ZA' },
  { name: 'South Korea', dialCode: '+82', flag: '🇰🇷', iso2: 'KR' },
  { name: 'South Sudan', dialCode: '+211', flag: '🇸🇸', iso2: 'SS' },
  { name: 'Spain', dialCode: '+34', flag: '🇪🇸', iso2: 'ES' },
  { name: 'Sri Lanka', dialCode: '+94', flag: '🇱🇰', iso2: 'LK' },
  { name: 'Sudan', dialCode: '+249', flag: '🇸🇩', iso2: 'SD' },
  { name: 'Suriname', dialCode: '+597', flag: '🇸🇷', iso2: 'SR' },
  { name: 'Sweden', dialCode: '+46', flag: '🇸🇪', iso2: 'SE' },
  { name: 'Switzerland', dialCode: '+41', flag: '🇨🇭', iso2: 'CH' },
  { name: 'Syria', dialCode: '+963', flag: '🇸🇾', iso2: 'SY' },
  { name: 'Taiwan', dialCode: '+886', flag: '🇹🇼', iso2: 'TW' },
  { name: 'Tajikistan', dialCode: '+992', flag: '🇹🇯', iso2: 'TJ' },
  { name: 'Tanzania', dialCode: '+255', flag: '🇹🇿', iso2: 'TZ' },
  { name: 'Thailand', dialCode: '+66', flag: '🇹🇭', iso2: 'TH' },
  { name: 'Timor-Leste', dialCode: '+670', flag: '🇹🇱', iso2: 'TL' },
  { name: 'Togo', dialCode: '+228', flag: '🇹🇬', iso2: 'TG' },
  { name: 'Tonga', dialCode: '+676', flag: '🇹🇴', iso2: 'TO' },
  { name: 'Trinidad and Tobago', dialCode: '+1-868', flag: '🇹🇹', iso2: 'TT' },
  { name: 'Tunisia', dialCode: '+216', flag: '🇹🇳', iso2: 'TN' },
  { name: 'Turkey', dialCode: '+90', flag: '🇹🇷', iso2: 'TR' },
  { name: 'Turkmenistan', dialCode: '+993', flag: '🇹🇲', iso2: 'TM' },
  { name: 'Tuvalu', dialCode: '+688', flag: '🇹🇻', iso2: 'TV' },
  { name: 'Uganda', dialCode: '+256', flag: '🇺🇬', iso2: 'UG' },
  { name: 'UK', dialCode: '+44', flag: '🇬🇧', iso2: 'GB' },
  { name: 'Ukraine', dialCode: '+380', flag: '🇺🇦', iso2: 'UA' },
  { name: 'United Arab Emirates', dialCode: '+971', flag: '🇦🇪', iso2: 'AE' },
  { name: 'USA', dialCode: '+1', flag: '🇺🇸', iso2: 'US' },
  { name: 'Uruguay', dialCode: '+598', flag: '🇺🇾', iso2: 'UY' },
  { name: 'Uzbekistan', dialCode: '+998', flag: '🇺🇿', iso2: 'UZ' },
  { name: 'Vanuatu', dialCode: '+678', flag: '🇻🇺', iso2: 'VU' },
  { name: 'Vatican City', dialCode: '+379', flag: '🇻🇦', iso2: 'VA' },
  { name: 'Venezuela', dialCode: '+58', flag: '🇻🇪', iso2: 'VE' },
  { name: 'Vietnam', dialCode: '+84', flag: '🇻🇳', iso2: 'VN' },
  { name: 'Yemen', dialCode: '+967', flag: '🇾🇪', iso2: 'YE' },
  { name: 'Zambia', dialCode: '+260', flag: '🇿🇲', iso2: 'ZM' },
  { name: 'Zimbabwe', dialCode: '+263', flag: '🇿🇼', iso2: 'ZW' },
];

const COUNTRY_ALIASES: Record<string, string> = {
  'united states': 'USA',
  'united states of america': 'USA',
  'us': 'USA',
  'united kingdom': 'UK',
  'great britain': 'UK',
  'britain': 'UK',
  'england': 'UK',
  'uae': 'United Arab Emirates',
  'dr congo': 'Congo (DRC)',
  'democratic republic of the congo': 'Congo (DRC)',
  'ivory coast': "Cote d'Ivoire",
};

export function findWorldCountry(input?: string): WorldCountryInfo | undefined {
  const clean = (input || '').trim().toLowerCase();
  if (!clean) return undefined;
  const aliased = COUNTRY_ALIASES[clean];
  const target = (aliased || clean).toLowerCase();
  return WORLD_COUNTRIES.find(
    (c) =>
      c.name.toLowerCase() === target ||
      c.iso2.toLowerCase() === target
  );
}

export function getDialCodeForCountry(country?: string): string {
  return findWorldCountry(country)?.dialCode || '';
}

export function applyDialCodeToPhone(currentPhone: string, nextDialCode: string): string {
  const trimmed = currentPhone.trim();
  if (!nextDialCode) return currentPhone;
  const cleanCode = nextDialCode.replace(/-/g, '');
  if (!trimmed) {
    return `${cleanCode} `;
  }
  const matchedPrefix = WORLD_COUNTRIES
    .map((c) => c.dialCode.replace(/-/g, ''))
    .sort((a, b) => b.length - a.length)
    .find((code) => trimmed.startsWith(code));

  if (matchedPrefix) {
    const rest = trimmed.slice(matchedPrefix.length).trimStart();
    return rest ? `${cleanCode} ${rest}` : `${cleanCode} `;
  }
  if (trimmed.startsWith('+')) {
    const rest = trimmed.replace(/^\+\d{1,5}\s*/, '');
    return rest ? `${cleanCode} ${rest}` : `${cleanCode} `;
  }
  return `${cleanCode} ${trimmed}`;
}

export const COUNTRY_CONFIGS: Record<string, CountryCurrencyConfig> = {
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

export const COUNTRY_FLAGS: Record<string, string> = Object.fromEntries(
  WORLD_COUNTRIES.map((c) => [c.name, c.flag])
);

export function getCountryFlag(country?: CountryCode | string): string {
  const matched = findWorldCountry(country);
  if (matched) return matched.flag;
  if (country && country in COUNTRY_FLAGS) {
    return COUNTRY_FLAGS[country];
  }
  return '🌍';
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
  if (country) {
    const matched = findWorldCountry(country);
    if (matched) {
      return {
        country: matched.name,
        currency: 'USD',
        rateFromUgx: 0.00028,
        decimals: 2,
        paymentMethods: ['Card'],
        cashOutMethods: ['Bank / Card'],
        phonePlaceholder: `${matched.dialCode.replace(/-/g, '')} 700 000 000`,
      };
    }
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
