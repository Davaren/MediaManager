import type { ReactNode } from 'react';

export type StatusPillVariant = 'ok' | 'off' | 'warn' | 'err';

interface Props {
  title: string;
  description: string;
  enabled: boolean;
  onEnabledChange: (value: boolean) => void;
  disabled?: boolean;
  statusLabel?: string;
  statusVariant?: StatusPillVariant;
  children?: ReactNode;
}

export default function AiCapabilityCard({
  title,
  description,
  enabled,
  onEnabledChange,
  disabled,
  statusLabel,
  statusVariant = 'off',
  children,
}: Props) {
  return (
    <div className={`ai-capability-card${enabled ? '' : ' ai-capability-card--disabled'}`}>
      <div className="ai-capability-card-header">
        <div>
          <h4 className="ai-capability-card-title">{title}</h4>
          <p className="ai-capability-card-desc">{description}</p>
        </div>
        <div className="ai-capability-card-header-actions">
          {statusLabel && (
            <span
              className={`ai-status-pill ai-status-pill--${statusVariant}`}
              title={statusLabel}
            >
              {statusLabel}
            </span>
          )}
          <label className="ai-capability-toggle" aria-label={`Enable ${title}`}>
            <input
              type="checkbox"
              checked={enabled}
              disabled={disabled}
              onChange={(e) => onEnabledChange(e.target.checked)}
            />
            <span className="ai-capability-toggle-slider" />
          </label>
        </div>
      </div>
      {enabled && children ? <div className="ai-capability-card-body">{children}</div> : null}
    </div>
  );
}
