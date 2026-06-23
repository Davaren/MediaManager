import { BackgroundTasksProvider } from './context/BackgroundTasks';
import { PhotoChangeCoordinatorProvider } from './context/PhotoChangeCoordinator';
import AppErrorBoundary from './components/AppErrorBoundary';
import AppContent from './app/AppContent';
import MigrationOverlay from './components/MigrationOverlay';

export default function App() {
  return (
    <AppErrorBoundary label="App">
      <BackgroundTasksProvider>
        <PhotoChangeCoordinatorProvider>
          <AppContent />
          <MigrationOverlay />
        </PhotoChangeCoordinatorProvider>
      </BackgroundTasksProvider>
    </AppErrorBoundary>
  );
}
