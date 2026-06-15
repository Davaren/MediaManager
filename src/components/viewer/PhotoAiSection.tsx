import { formatDate } from '../../format';
import type { PhotoAnalysisSummary } from '../../shared/types';

interface Props {
  analysis?: PhotoAnalysisSummary;
  isAnalyzing?: boolean;
  onAnalyze?: () => void;
  onPersonClick?: (name: string) => void;
  onSceneClick?: (tag: string) => void;
  compact?: boolean;
}

function analysisStatusLabel(analysis: PhotoAnalysisSummary | undefined, isAnalyzing: boolean): string {
  if (isAnalyzing) return 'Analyzing…';
  if (!analysis) return 'Not analyzed';
  if (analysis.status === 'pending') return 'Pending';
  if (analysis.status === 'failed') return 'Analysis failed';
  if (analysis.status === 'skipped') return 'Skipped';
  if (analysis.analyzedAt) return `Analyzed ${formatDate(analysis.analyzedAt)}`;
  return 'Analyzed';
}

export default function PhotoAiSection({
  analysis,
  isAnalyzing,
  onAnalyze,
  onPersonClick,
  onSceneClick,
  compact,
}: Props) {
  const hasChips =
    (analysis?.personNames.length ?? 0) > 0 || (analysis?.sceneTags.length ?? 0) > 0;
  const faceCount = analysis?.faceCount ?? 0;
  const analyzeLabel = analysis?.analyzedAt ? 'Re-analyze' : 'Analyze';

  return (
    <div className={`preview-ai-section${compact ? ' preview-ai-section--compact' : ''}`}>
      <div className="preview-ai-section-header">
        <span className={`preview-ai-status${isAnalyzing ? ' preview-ai-status--active' : ''}`}>
          {analysisStatusLabel(analysis, !!isAnalyzing)}
        </span>
        {onAnalyze && (
          <button
            type="button"
            className="button-secondary preview-ai-analyze-btn"
            disabled={isAnalyzing}
            onClick={onAnalyze}
          >
            {isAnalyzing ? 'Analyzing…' : analyzeLabel}
          </button>
        )}
      </div>
      {hasChips ? (
        <div className="preview-ai-chips">
          {analysis!.personNames.map((name) =>
            onPersonClick ? (
              <button
                key={name}
                type="button"
                className="tag-chip tag-chip--person tag-chip--interactive"
                onClick={() => onPersonClick(name)}
              >
                {name}
              </button>
            ) : (
              <span key={name} className="tag-chip tag-chip--person">
                {name}
              </span>
            ),
          )}
          {analysis!.sceneTags.map((tag) =>
            onSceneClick ? (
              <button
                key={tag}
                type="button"
                className="tag-chip tag-chip--scene tag-chip--interactive"
                onClick={() => onSceneClick(tag)}
              >
                {tag}
              </button>
            ) : (
              <span key={tag} className="tag-chip tag-chip--scene">
                {tag}
              </span>
            ),
          )}
        </div>
      ) : faceCount > 0 ? (
        <p className="preview-ai-empty">{faceCount} face{faceCount === 1 ? '' : 's'} detected</p>
      ) : (
        !isAnalyzing && <p className="preview-ai-empty">No AI results yet</p>
      )}
    </div>
  );
}
