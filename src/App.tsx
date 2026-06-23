import { BackgroundTasksProvider } from './context/BackgroundTasks';
import { OrchestrationProvider } from './orchestration/OrchestrationProvider';
import { OrchestrationFindTaskBridge } from './orchestration/OrchestrationFindTaskBridge';
import { SourceScanOrchestrationBridge } from './orchestration/SourceScanOrchestrationBridge';
import AppErrorBoundary from './components/AppErrorBoundary';
import AppContent from './app/AppContent';
import MigrationOverlay from './components/MigrationOverlay';

export default function App() {
  return (
    <AppErrorBoundary label="App">
      <BackgroundTasksProvider>
        <OrchestrationProvider>
          <OrchestrationFindTaskBridge />
          <SourceScanOrchestrationBridge />
          <AppContent />
          <MigrationOverlay />
        </OrchestrationProvider>
      </BackgroundTasksProvider>
    </AppErrorBoundary>
  );
}
