import { BackgroundTasksProvider } from './context/BackgroundTasks';
import { PhotoChangeCoordinatorProvider } from './context/PhotoChangeCoordinator';
import AppErrorBoundary from './components/AppErrorBoundary';
import AppContent from './app/AppContent';

export default function App() {
  return (
    <AppErrorBoundary label="App">
      <BackgroundTasksProvider>
        <PhotoChangeCoordinatorProvider>
          <AppContent />
        </PhotoChangeCoordinatorProvider>
      </BackgroundTasksProvider>
    </AppErrorBoundary>
  );
}
