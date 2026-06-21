import type { PhoneAppKind } from '../../../../../src/shared/types';

export interface KnownAppDef {
  kind: Exclude<PhoneAppKind, 'generic'>;
  displayName: string;
  iosDomains: string[];
  androidPackages: string[];
}

export const KNOWN_APPS: KnownAppDef[] = [
  {
    kind: 'whatsapp',
    displayName: 'WhatsApp',
    iosDomains: [
      'AppDomainGroup-group.net.whatsapp.WhatsApp.shared',
      'AppDomain-net.whatsapp.WhatsApp',
    ],
    androidPackages: ['com.whatsapp', 'com.whatsapp.w4b'],
  },
  {
    kind: 'telegram',
    displayName: 'Telegram',
    iosDomains: [
      'AppDomain-ph.telegra.Telegraph',
      'AppDomain-org.telegram.Telegram',
    ],
    androidPackages: ['org.telegram.messenger', 'org.telegram.messenger.web'],
  },
];

export function parseIosBundleFromDomain(domain: string): string {
  if (domain.startsWith('AppDomainGroup-group.')) {
    return domain.slice('AppDomainGroup-group.'.length);
  }
  if (domain.startsWith('AppDomain-')) {
    return domain.slice('AppDomain-'.length);
  }
  return domain;
}

export function classifyAppKind(bundleOrPackage: string): PhoneAppKind {
  const lower = bundleOrPackage.toLowerCase();
  for (const app of KNOWN_APPS) {
    if (
      app.iosDomains.some((d) => parseIosBundleFromDomain(d).toLowerCase() === lower) ||
      app.androidPackages.some((p) => p.toLowerCase() === lower)
    ) {
      return app.kind;
    }
  }
  if (lower.includes('whatsapp')) return 'whatsapp';
  if (lower.includes('telegram') || lower.includes('telegra')) return 'telegram';
  return 'generic';
}

export function displayNameForApp(bundleOrPackage: string, kind: PhoneAppKind): string {
  if (kind !== 'generic') {
    const known = KNOWN_APPS.find((a) => a.kind === kind);
    if (known) return known.displayName;
  }
  const parts = bundleOrPackage.split('.');
  const last = parts[parts.length - 1];
  if (!last) return bundleOrPackage;
  return last.charAt(0).toUpperCase() + last.slice(1);
}

export function iosDomainForKind(kind: Exclude<PhoneAppKind, 'generic'>, domains: string[]): string | undefined {
  const def = KNOWN_APPS.find((a) => a.kind === kind);
  if (!def) return undefined;
  for (const candidate of def.iosDomains) {
    if (domains.includes(candidate)) return candidate;
  }
  return domains.find((d) => {
    const bundle = parseIosBundleFromDomain(d).toLowerCase();
    return def.iosDomains.some((c) => parseIosBundleFromDomain(c).toLowerCase() === bundle);
  });
}

export function androidPackageForKind(
  kind: Exclude<PhoneAppKind, 'generic'>,
  packages: string[],
): string | undefined {
  const def = KNOWN_APPS.find((a) => a.kind === kind);
  if (!def) return undefined;
  for (const candidate of def.androidPackages) {
    if (packages.includes(candidate)) return candidate;
  }
  return packages.find((p) => def.androidPackages.some((c) => p.toLowerCase().startsWith(c.toLowerCase())));
}
