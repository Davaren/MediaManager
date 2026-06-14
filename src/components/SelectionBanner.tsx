import { selectionActionLabel } from '../shared/photoActions';

interface Props {
  count: number;
  onSendToFolder?: () => void;
  onDownload?: () => void;
  onDelete?: () => void;
  onClear: () => void;
  /** When true, the send action copies instead of moving (phone backup selection). */
  copyOnly?: boolean;
}

export default function SelectionBanner({
  count,
  onSendToFolder,
  onDownload,
  onDelete,
  onClear,
  copyOnly,
}: Props) {
  return (
    <div className="selection-banner">
      <span>{count} selected</span>
      {onDownload && (
        <button className="button-secondary" onClick={onDownload}>
          {selectionActionLabel('download', copyOnly)}
        </button>
      )}
      {onSendToFolder && (
        <button className="button-secondary" onClick={onSendToFolder}>
          {selectionActionLabel('sendToFolder', copyOnly)}
        </button>
      )}
      {onDelete && (
        <button className="button-danger" onClick={onDelete}>
          {selectionActionLabel('delete', copyOnly)}
        </button>
      )}
      <button className="button-secondary" onClick={onClear}>
        {selectionActionLabel('clear', copyOnly)}
      </button>
    </div>
  );
}
