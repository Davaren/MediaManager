import { useState } from 'react';
import { api } from '../../../api';
import { canvasToBase64, flattenDocument } from '../engine/compositor';
import type { EditorDocument } from '../engine/document';
import type { ExportFormat, ExportMode, PhotoRecord } from '../../../shared/types';
import { confirmAsync } from '../../../lib/globalFeedback';
import Dialog from '../../../components/ui/Dialog';

interface Props {
  photo: PhotoRecord;
  doc: EditorDocument;
  standalone?: boolean;
  onClose: () => void;
  onExported: () => void;
}

function downloadCanvas(canvas: HTMLCanvasElement, filename: string, format: ExportFormat, quality: number): Promise<void> {
  const mime =
    format === 'png' ? 'image/png' : format === 'webp' ? 'image/webp' : 'image/jpeg';
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          reject(new Error('Failed to encode image'));
          return;
        }
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = filename;
        a.click();
        URL.revokeObjectURL(a.href);
        resolve();
      },
      mime,
      format === 'png' ? undefined : quality / 100,
    );
  });
}

export default function ExportDialog({ photo, doc, standalone = false, onClose, onExported }: Props) {
  const [width, setWidth] = useState(doc.width);
  const [height, setHeight] = useState(doc.height);
  const [format, setFormat] = useState<ExportFormat>('jpg');
  const [quality, setQuality] = useState(90);
  const [lockAspect, setLockAspect] = useState(true);
  const [busy, setBusy] = useState(false);
  const aspect = doc.width / doc.height;

  const exportWith = async (mode: ExportMode) => {
    if (
      !standalone &&
      mode === 'overwrite' &&
      !(await confirmAsync({
        message: 'Overwrite the original file? This cannot be undone.',
        destructive: true,
      }))
    ) {
      return;
    }
    setBusy(true);
    try {
      const flat = flattenDocument(doc);
      if (standalone) {
        const out = document.createElement('canvas');
        out.width = width;
        out.height = height;
        out.getContext('2d')!.drawImage(flat, 0, 0, width, height);
        const ext = format === 'jpg' ? 'jpg' : format;
        const baseName = photo.name.replace(/\.[^.]+$/, '') || 'Untitled';
        await downloadCanvas(out, `${baseName}.${ext}`, format, quality);
      } else {
        const imageBase64 = await canvasToBase64(flat);
        await api.exportImage({
          photoId: photo.id,
          imageBase64,
          width,
          height,
          format,
          quality,
          mode,
        });
      }
      onExported();
      onClose();
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open onClose={onClose} title="Export Image">
        <label>
          Width
          <input
            type="number"
            value={width}
            onChange={(e) => {
              const w = Number(e.target.value);
              setWidth(w);
              if (lockAspect) setHeight(Math.round(w / aspect));
            }}
          />
        </label>
        <label>
          Height
          <input
            type="number"
            value={height}
            onChange={(e) => {
              const h = Number(e.target.value);
              setHeight(h);
              if (lockAspect) setWidth(Math.round(h * aspect));
            }}
          />
        </label>
        <label>
          <input type="checkbox" checked={lockAspect} onChange={(e) => setLockAspect(e.target.checked)} />
          Lock aspect ratio
        </label>
        <label>
          Format
          <select value={format} onChange={(e) => setFormat(e.target.value as ExportFormat)}>
            <option value="jpg">JPEG</option>
            <option value="png">PNG</option>
            <option value="webp">WebP</option>
          </select>
        </label>
        {format !== 'png' && (
          <label>
            Quality
            <input type="range" min={1} max={100} value={quality} onChange={(e) => setQuality(Number(e.target.value))} />
            {quality}%
          </label>
        )}
        <div className="editor-dialog-actions">
          <button className="button-secondary" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button className="button-secondary" disabled={busy} onClick={() => void exportWith('copy')}>
            {standalone ? 'Download' : 'Save Copy'}
          </button>
          {!standalone && (
            <button className="button-primary" disabled={busy} onClick={() => void exportWith('overwrite')}>
              Overwrite Original
            </button>
          )}
        </div>
    </Dialog>
  );
}
