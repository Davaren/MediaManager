import 'react-native-gesture-handler';
import { enableScreens } from 'react-native-screens';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import { ConfirmProvider } from './context/Confirm';
import { ToastProvider } from './context/Toast';
import './styles/critical.css';
import { loadDeferredStyles } from './styles/loadStyles';
import { bootMark } from './shared/bootLog';

bootMark('renderer:module-load');

// Native stack screens are unreliable in the Electron/web bundle; use JS fallback.
enableScreens(false);

bootMark('renderer:deferred-styles-start');
loadDeferredStyles();
bootMark('renderer:deferred-styles-queued');

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      refetchOnWindowFocus: false,
    },
  },
});

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <ConfirmProvider>
          <App />
        </ConfirmProvider>
      </ToastProvider>
    </QueryClientProvider>
  </React.StrictMode>,
);
bootMark('renderer:react-root-render');
