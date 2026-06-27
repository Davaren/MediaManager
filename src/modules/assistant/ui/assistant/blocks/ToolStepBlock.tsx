import type { AssistantMessageBlock } from '../../../../../shared/agentBlocks';

export function ToolStepBlock({ block }: { block: Extract<AssistantMessageBlock, { type: 'tool_step' }> }) {
  return (
    <details className="assistant-block assistant-block--tool-step">
      <summary>
        <span className="assistant-tool-step-label">{block.label}</span>
        <span className="assistant-tool-step-summary">{block.summary}</span>
      </summary>
    </details>
  );
}
