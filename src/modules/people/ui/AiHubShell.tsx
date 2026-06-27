import type { ReactNode } from 'react';
import { useViewport } from '../../../hooks/useViewport';
import { isCompactLayout } from '../../../platform';
import AppToolbar from '../../../components/AppToolbar';
import SegmentedControl from '../../../components/ui/SegmentedControl';
import TabList, { type TabListItem } from '../../../components/ui/TabList';
import { useBackgroundTaskState } from '../../../context/BackgroundTasks';
import type { AiHubTab } from './AiHubPanel';

export const AI_HUB_TAB_LABELS: Record<AiHubTab, string> = {
  people: 'People',
  analyze: 'Analyze',
  review: 'Review',
  generate: 'Generate',
};

const HUB_TABS: AiHubTab[] = ['people', 'analyze', 'review', 'generate'];

interface Props {
  activeTab: AiHubTab;
  onTabChange: (tab: AiHubTab) => void;
  reviewBadgeCount?: number;
  title: string;
  leadingSlot?: ReactNode;
  children: ReactNode;
}

export default function AiHubShell({
  activeTab,
  onTabChange,
  reviewBadgeCount = 0,
  title,
  leadingSlot,
  children,
}: Props) {
  const { layout } = useViewport();
  const compact = isCompactLayout(layout);
  const { runningTasks } = useBackgroundTaskState();
  const analysisRunning = runningTasks.some((t) => t.kind === 'ai-analysis');

  const tabOptions = HUB_TABS.map((tab) => ({
    value: tab,
    label:
      tab === 'review' && reviewBadgeCount > 0 ? (
        <span className="ai-hub-tab-option">
          {AI_HUB_TAB_LABELS[tab]}
          <span className="ai-hub-tab-badge">{reviewBadgeCount}</span>
        </span>
      ) : tab === 'analyze' && analysisRunning ? (
        <span className="ai-hub-tab-option">
          {AI_HUB_TAB_LABELS[tab]}
          <span className="ai-hub-tab-badge ai-hub-tab-badge--running" aria-label="Analysis running">
            ⟳
          </span>
        </span>
      ) : (
        AI_HUB_TAB_LABELS[tab]
      ),
  }));

  const hubTabItems: TabListItem<AiHubTab>[] = HUB_TABS.map((tab) => ({
    value: tab,
    label: AI_HUB_TAB_LABELS[tab],
    trailing:
      tab === 'review' && reviewBadgeCount > 0 ? (
        <span className="app-tab-count dupe-tab-count">{reviewBadgeCount}</span>
      ) : tab === 'analyze' && analysisRunning ? (
        <span
          className="app-tab-count dupe-tab-count dupe-tab-count--running"
          aria-label="Analysis running"
        >
          ⟳
        </span>
      ) : undefined,
  }));

  const hubTabs = compact ? (
    <SegmentedControl
      value={activeTab}
      options={tabOptions}
      onChange={onTabChange}
      aria-label="AI hub sections"
      className="ai-hub-segmented"
    />
  ) : (
    <TabList
      value={activeTab}
      items={hubTabItems}
      onChange={onTabChange}
      aria-label="AI hub sections"
      className="ai-hub-tabs"
    />
  );

  return (
    <div className="ai-hub-panel">
      <AppToolbar
        title={title}
        variant="tabbed"
        leadingSlot={leadingSlot}
        aria-label={title}
        endSlot={compact ? hubTabs : undefined}
      >
        {!compact && hubTabs}
      </AppToolbar>
      <div className="ai-hub-body">{children}</div>
    </div>
  );
}
