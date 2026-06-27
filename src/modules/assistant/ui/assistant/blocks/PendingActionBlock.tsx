import type { AssistantMessageBlock } from '../../../../../shared/agentBlocks';

export function PendingActionBlock({
  block,
  disabled,
  onConfirm,
  onDismiss,
}: {
  block: Extract<AssistantMessageBlock, { type: 'pending_action' }>;
  disabled?: boolean;
  onConfirm?: () => void;
  onDismiss?: () => void;
}) {
  return (
    <div className="assistant-block assistant-block--pending">
      <p className="assistant-pending-title">{block.action.title}</p>
      <p className="assistant-pending-summary">{block.action.summary}</p>
      <div className="assistant-pending-actions">
        <button
          type="button"
          className="button-primary"
          disabled={disabled}
          onClick={onConfirm}
        >
          Confirm
        </button>
        <button
          type="button"
          className="button-secondary"
          disabled={disabled}
          onClick={onDismiss}
        >
          Cancel
        </button>
      </div>
    </div>
  );
}
