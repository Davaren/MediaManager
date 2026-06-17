/** Searchable date text variants for a photo capture timestamp (local timezone). */
export function collectDateSearchFields(dateTakenMs: number): string[] {
  if (!Number.isFinite(dateTakenMs) || dateTakenMs <= 0) return [];

  const d = new Date(dateTakenMs);
  if (Number.isNaN(d.getTime())) return [];

  const year = d.getFullYear();
  const month = d.getMonth() + 1;
  const day = d.getDate();
  if (!Number.isFinite(year) || year < 1970 || year > 2100) return [];

  const parts: string[] = [String(year)];

  parts.push(`${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`);
  parts.push(`${year}-${month}-${day}`);

  parts.push(d.toLocaleString(undefined, { month: 'long', year: 'numeric' }));
  parts.push(d.toLocaleString(undefined, { month: 'long', day: 'numeric', year: 'numeric' }));
  parts.push(d.toLocaleString(undefined, { month: 'short', year: 'numeric' }));

  const monthLong = d.toLocaleString('en-US', { month: 'long' });
  const monthShort = d.toLocaleString('en-US', { month: 'short' });
  parts.push(monthLong);
  parts.push(monthShort);
  parts.push(`${monthLong} ${year}`);
  parts.push(`${monthShort} ${year}`);

  parts.push(d.toLocaleDateString(undefined));

  return parts.filter(Boolean);
}
