interface Props {
  axis: 'horizontal' | 'vertical';
  edge: 'start' | 'end';
  onPointerDown: (e: React.PointerEvent) => void;
  label?: string;
}

export default function ResizeHandle({ axis, edge, onPointerDown, label }: Props) {
  const className = [
    'resize-handle',
    axis === 'horizontal' ? 'resize-handle-h' : 'resize-handle-v',
    edge === 'start' ? 'resize-handle-start' : 'resize-handle-end',
  ].join(' ');

  return (
    <div
      className={className}
      role="separator"
      aria-orientation={axis === 'horizontal' ? 'vertical' : 'horizontal'}
      aria-label={label ?? 'Resize panel'}
      onPointerDown={onPointerDown}
    />
  );
}
