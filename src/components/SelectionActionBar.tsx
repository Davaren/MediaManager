import { useViewport } from '../hooks/useViewport';
import { isCompactLayout } from '../platform';
import { selectionActionLabel } from '../shared/photoActions';
import ToolbarOverflowButton from './ui/ToolbarOverflowButton';
import { MenuItem } from './ui/Menu';

interface Props {
  count: number;
  onSendToFolder?: () => void;
  onDownload?: () => void;
  onExport?: () => void;
  onEmbedMetadata?: () => void;
  onStraighten?: () => void;
  onDelete?: () => void;
  onClear: () => void;
  copyOnly?: boolean;
}

export default function SelectionActionBar({
  count,
  onSendToFolder,
  onDownload,
  onExport,
  onEmbedMetadata,
  onStraighten,
  onDelete,
  onClear,
  copyOnly,
}: Props) {
  const { layout } = useViewport();
  const compact = isCompactLayout(layout);

  const primaryActions = (
    <>
      {onDownload && (
        <button
          type="button"
          className="button-secondary"
          aria-label={selectionActionLabel('download', copyOnly)}
          onClick={onDownload}
        >
          {selectionActionLabel('download', copyOnly)}
        </button>
      )}
      {onExport && (
        <button
          type="button"
          className="button-secondary"
          aria-label={selectionActionLabel('export', copyOnly)}
          onClick={onExport}
        >
          {selectionActionLabel('export', copyOnly)}
        </button>
      )}
      {onEmbedMetadata && (
        <button
          type="button"
          className="button-secondary"
          aria-label="Embed metadata"
          onClick={onEmbedMetadata}
        >
          Embed metadata
        </button>
      )}
      {onSendToFolder && (
        <button
          type="button"
          className="button-secondary"
          aria-label={selectionActionLabel('sendToFolder', copyOnly)}
          onClick={onSendToFolder}
        >
          {selectionActionLabel('sendToFolder', copyOnly)}
        </button>
      )}
      {onStraighten && count === 1 && (
        <button type="button" className="button-secondary" aria-label="Straighten" onClick={onStraighten}>
          Straighten
        </button>
      )}
      {onDelete && (
        <button
          type="button"
          className="button-danger"
          aria-label={selectionActionLabel('delete', copyOnly)}
          onClick={onDelete}
        >
          {selectionActionLabel('delete', copyOnly)}
        </button>
      )}
    </>
  );

  return (
    <div className="selection-action-bar" role="toolbar" aria-label="Selection actions">
      <span className="selection-action-bar-count" aria-live="polite">
        {count.toLocaleString()} selected
      </span>
      {compact ? (
        <div className="selection-action-bar-actions selection-action-bar-actions--compact">
          {onDownload ? (
            <button
              type="button"
              className="button-secondary selection-action-bar-primary"
              aria-label={selectionActionLabel('download', copyOnly)}
              onClick={onDownload}
            >
              {selectionActionLabel('download', copyOnly)}
            </button>
          ) : null}
          {onSendToFolder || onExport || onStraighten || onDelete ? (
            <ToolbarOverflowButton label="More selection actions" align="right">
              {onSendToFolder ? (
                <MenuItem onSelect={onSendToFolder}>
                  {selectionActionLabel('sendToFolder', copyOnly)}
                </MenuItem>
              ) : null}
              {onExport ? (
                <MenuItem onSelect={onExport}>{selectionActionLabel('export', copyOnly)}</MenuItem>
              ) : null}
              {onEmbedMetadata ? (
                <MenuItem onSelect={onEmbedMetadata}>Embed metadata</MenuItem>
              ) : null}
              {onStraighten && count === 1 ? (
                <MenuItem onSelect={onStraighten}>Straighten</MenuItem>
              ) : null}
              {onDelete ? (
                <MenuItem onSelect={onDelete} className="menu-item-danger">
                  {selectionActionLabel('delete', copyOnly)}
                </MenuItem>
              ) : null}
              <MenuItem onSelect={onClear}>{selectionActionLabel('clear', copyOnly)}</MenuItem>
            </ToolbarOverflowButton>
          ) : (
            <button
              type="button"
              className="button-secondary"
              aria-label={selectionActionLabel('clear', copyOnly)}
              onClick={onClear}
            >
              {selectionActionLabel('clear', copyOnly)}
            </button>
          )}
        </div>
      ) : (
        <div className="selection-action-bar-actions">
          {primaryActions}
          <button
            type="button"
            className="button-secondary"
            aria-label={selectionActionLabel('clear', copyOnly)}
            onClick={onClear}
          >
            {selectionActionLabel('clear', copyOnly)}
          </button>
        </div>
      )}
    </div>
  );
}
