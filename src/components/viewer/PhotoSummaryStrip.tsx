import { formatDate } from '../../format';
import { photoDimensions } from '../../shared/photoDimensions';
import { recordSortDateMs } from '../../shared/recordSortDate';
import type { PhotoSummary } from '../../shared/types';

interface Props {
  photo: PhotoSummary;
  canAnalyze?: boolean;
  onClick?: () => void;
}

export default function PhotoSummaryStrip({ photo, canAnalyze, onClick }: Props) {
  const dateMs = recordSortDateMs(photo);
  const caption = photo.metadata?.caption?.trim();
  const personCount = photo.analysis?.personNames.length ?? 0;
  const sceneCount = photo.analysis?.sceneTags.length ?? 0;
  const aiParts: string[] = [];
  if (canAnalyze && personCount > 0) aiParts.push(`${personCount} person${personCount === 1 ? '' : 's'}`);
  if (canAnalyze && sceneCount > 0) aiParts.push(`${sceneCount} tag${sceneCount === 1 ? '' : 's'}`);

  const parts = [
    dateMs ? formatDate(dateMs) : null,
    photoDimensions(photo),
    photo.geo?.displayName ?? photo.geo?.city ?? photo.geo?.country ?? null,
    caption ? truncate(caption, 48) : null,
    aiParts.length > 0 ? aiParts.join(' · ') : null,
  ].filter(Boolean);

  if (parts.length === 0) return null;

  const content = parts.join(' · ');

  if (onClick) {
    return (
      <button type="button" className="photo-summary-strip" onClick={onClick} title="Show details">
        {content}
      </button>
    );
  }

  return <div className="photo-summary-strip photo-summary-strip--static">{content}</div>;
}

function truncate(text: string, max: number): string {
  if (text.length <= max) return text;
  return `${text.slice(0, max - 1)}…`;
}
