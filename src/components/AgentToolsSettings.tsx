import {
  AGENT_TOOL_CATALOG,
  AGENT_TOOL_CATEGORY_LABELS,
  agentRiskLabel,
  defaultAgentEnabledTools,
  mergeAgentEnabledTools,
  toggleableAgentTools,
  type AgentToolCategory,
  type AgentToolId,
} from '../shared/agentTools';
import type { AiSettings } from '../shared/types';
import '../styles/components/assistant.css';

interface Props {
  settings: AiSettings;
  disabled?: boolean;
  onChange: (agentEnabledTools: Partial<Record<AgentToolId, boolean>>) => void;
}

const CATEGORY_ORDER: AgentToolCategory[] = [
  'search',
  'library',
  'organize',
  'duplicates',
  'analysis',
];

export default function AgentToolsSettings({ settings, disabled, onChange }: Props) {
  const enabled = mergeAgentEnabledTools(settings.agentEnabledTools);
  const toggleable = toggleableAgentTools();

  const setToolEnabled = (id: AgentToolId, value: boolean) => {
    onChange({ ...settings.agentEnabledTools, [id]: value });
  };

  const resetDefaults = () => {
    onChange(defaultAgentEnabledTools());
  };

  const enableReadOnly = () => {
    const next = { ...enabled };
    for (const tool of AGENT_TOOL_CATALOG) {
      if (tool.risk === 'read' || tool.risk === 'plan') {
        next[tool.id] = true;
      }
    }
    onChange(next);
  };

  return (
    <div className={`agent-tools-settings${disabled ? ' agent-tools-settings--disabled' : ''}`}>
      <h6 className="agent-tools-settings-title">Assistant tools</h6>
      <p className="metadata-hint">
        Choose which tools the agent may use. Action tools require confirmation in the Assistant
        chat.
      </p>

      {CATEGORY_ORDER.map((category) => {
        const tools = toggleable.filter((t) => t.category === category);
        if (tools.length === 0) return null;
        return (
          <div key={category} className="agent-tools-category">
            <h6 className="agent-tools-category-title">{AGENT_TOOL_CATEGORY_LABELS[category]}</h6>
            <ul className="agent-tools-list">
              {tools.map((tool) => (
                <li key={tool.id} className="agent-tools-row">
                  <label className="wizard-check agent-tools-row-check">
                    <input
                      type="checkbox"
                      checked={enabled[tool.id]}
                      disabled={disabled}
                      onChange={(e) => setToolEnabled(tool.id, e.target.checked)}
                    />
                    <span className="agent-tools-row-label">{tool.label}</span>
                  </label>
                  <span className={`agent-tools-risk agent-tools-risk--${tool.risk}`}>
                    {agentRiskLabel(tool.risk)}
                  </span>
                  <p className="metadata-hint agent-tools-row-desc">{tool.description}</p>
                  {tool.risk === 'action' && (
                    <p className="metadata-hint agent-tools-row-note">
                      Requires confirmation in Assistant chat.
                    </p>
                  )}
                </li>
              ))}
            </ul>
          </div>
        );
      })}

      <div className="agent-tools-actions">
        <button
          type="button"
          className="button-secondary"
          disabled={disabled}
          onClick={enableReadOnly}
        >
          Enable read-only tools
        </button>
        <button
          type="button"
          className="button-secondary"
          disabled={disabled}
          onClick={resetDefaults}
        >
          Reset to defaults
        </button>
      </div>
    </div>
  );
}
