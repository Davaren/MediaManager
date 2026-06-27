import type { Settings } from '../../src/shared/types';
import { sanitizeSettingsForClient } from '../settingsSanitize';

export function sendClientSettings(
  sendJson: (status: number, body: unknown) => void,
  settings: Settings,
): void {
  sendJson(200, sanitizeSettingsForClient(settings));
}
