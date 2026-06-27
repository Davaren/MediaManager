import type { PhoneBrowserCapabilities } from '../../../../shared/types';
import { formatDate } from '../../../../format';

interface Props {
  capabilities: PhoneBrowserCapabilities | null;
  locked?: boolean;
  onUnlock?: () => void;
}

export default function PhoneDeviceBanner({ capabilities, locked, onUnlock }: Props) {
  const device = capabilities?.device;
  const name = device?.name ?? 'Phone backup';
  const os = device?.osVersion;
  const lastBackup =
    device?.lastBackupDate != null ? formatDate(device.lastBackupDate) : undefined;
  const handler = capabilities?.handlerId;
  const platform = capabilities?.platform;

  return (
    <div className="phone-device-banner" aria-label="Backup device information">
      <span className="phone-device-banner-title">{name}</span>
      {platform ? <span className="phone-device-banner-chip">{platform === 'ios' ? 'iOS' : 'Android'}</span> : null}
      {os ? (
        <span className="phone-device-banner-chip">
          {platform === 'android' ? 'Android' : 'iOS'} {os}
        </span>
      ) : null}
      {lastBackup ? <span className="phone-device-banner-chip">Backed up {lastBackup}</span> : null}
      {handler ? (
        <span className="phone-device-banner-chip" title="Backup format handler">
          {handler.replace(/-/g, ' ')}
        </span>
      ) : null}
      {locked ? (
        <>
          <span className="phone-device-banner-chip locked">Locked</span>
          {onUnlock ? (
            <button type="button" className="button-secondary phone-device-banner-unlock" onClick={onUnlock}>
              Enter password…
            </button>
          ) : null}
        </>
      ) : null}
    </div>
  );
}
