export function telHref(phone: string): string {
  const digits = phone.replace(/[^\d+]/g, '').replace(/^\+(?=.*\+)/, '');
  return `tel:${digits || phone.trim()}`;
}

export function mailtoHref(email: string): string {
  return `mailto:${encodeURIComponent(email.trim())}`;
}
