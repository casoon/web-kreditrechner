const eurFormatter = new Intl.NumberFormat('de-DE', {
  style: 'currency',
  currency: 'EUR',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const eurRoundedFormatter = new Intl.NumberFormat('de-DE', {
  style: 'currency',
  currency: 'EUR',
  minimumFractionDigits: 0,
  maximumFractionDigits: 0,
});

const percentFormatter = new Intl.NumberFormat('de-DE', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const numberFormatter = new Intl.NumberFormat('de-DE', {
  minimumFractionDigits: 0,
  maximumFractionDigits: 1,
});

export function formatEur(value: number, decimals: 0 | 2 = 2): string {
  const safe = Number.isFinite(value) ? value : 0;
  return decimals === 0 ? eurRoundedFormatter.format(safe) : eurFormatter.format(safe);
}

export function formatPercent(rateDecimal: number): string {
  const safe = Number.isFinite(rateDecimal) ? rateDecimal * 100 : 0;
  return `${percentFormatter.format(safe)} %`;
}

export function formatDateDe(iso: string | null | undefined): string {
  if (!iso) return '—';
  const [y, m, d] = iso.split('-');
  if (!y || !m || !d) return iso;
  return `${d}.${m}.${y}`;
}

export function formatMonthYearDe(iso: string | null | undefined): string {
  if (!iso) return '—';
  const [y, m] = iso.split('-');
  if (!y || !m) return iso;
  return `${m}/${y}`;
}

export function formatYears(months: number): string {
  if (!Number.isFinite(months) || months <= 0) return '0 Jahre';
  const years = months / 12;
  return `${numberFormatter.format(years)} Jahre`;
}

export function formatCompactEur(value: number): string {
  if (Math.abs(value) >= 1000) {
    return `${Math.round(value / 1000)} T€`;
  }
  return formatEur(value, 0);
}
