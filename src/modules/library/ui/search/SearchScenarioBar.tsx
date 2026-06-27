import { SEARCH_SCENARIOS } from '../../../../shared/librarySearch';
import type { LibrarySearchState } from '../../../../shared/librarySearch';

interface Props {
  onApplyScenario: (patch: Partial<LibrarySearchState>) => void;
}

export function SearchScenarioBar({ onApplyScenario }: Props) {
  return (
    <div className="search-hub-scenarios" role="group" aria-label="Search scenarios">
      {SEARCH_SCENARIOS.map((scenario) => (
        <button
          key={scenario.id}
          type="button"
          className="search-hub-scenario-chip"
          onClick={() => onApplyScenario(scenario.patch)}
        >
          {scenario.label}
        </button>
      ))}
    </div>
  );
}
