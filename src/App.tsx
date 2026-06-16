import { BackgroundTasksProvider } from './context/BackgroundTasks';
import AppErrorBoundary from './components/AppErrorBoundary';
import AppContent from './app/AppContent';

export default function App() {
  return (
    <AppErrorBoundary label="App">
      <BackgroundTasksProvider>
        <AppContent />
      </BackgroundTasksProvider>
    </AppErrorBoundary>
  );
}
