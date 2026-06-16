import { BackgroundTasksProvider } from './context/BackgroundTasks';
import AppContent from './app/AppContent';

export default function App() {
  return (
    <BackgroundTasksProvider>
      <AppContent />
    </BackgroundTasksProvider>
  );
}
