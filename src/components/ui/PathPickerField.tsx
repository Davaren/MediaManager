interface Props {
  label: string;
  value: string;
  onChange?: (value: string) => void;
  readOnly?: boolean;
  disabled?: boolean;
  placeholder?: string;
  onBrowse?: () => void;
  browseDisabled?: boolean;
  browseLabel?: string;
  onEnter?: () => void;
  hint?: string;
}

export default function PathPickerField({
  label,
  value,
  onChange,
  readOnly = false,
  disabled = false,
  placeholder,
  onBrowse,
  browseDisabled = false,
  browseLabel = 'Browse…',
  onEnter,
  hint,
}: Props) {
  return (
    <label className="send-to-folder-field">
      <span>{label}</span>
      <div className="send-to-folder-path-row">
        <input
          type="text"
          value={value}
          readOnly={readOnly}
          disabled={disabled}
          placeholder={placeholder}
          title={value || undefined}
          onChange={onChange ? (e) => onChange(e.target.value) : undefined}
          onKeyDown={
            onEnter
              ? (e) => {
                  if (e.key === 'Enter') onEnter();
                }
              : undefined
          }
        />
        {onBrowse && (
          <button
            type="button"
            className="button-secondary"
            disabled={disabled || browseDisabled}
            onClick={onBrowse}
          >
            {browseLabel}
          </button>
        )}
      </div>
      {hint && <span className="send-to-folder-hint">{hint}</span>}
    </label>
  );
}
