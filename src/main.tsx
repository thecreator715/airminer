import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import { ErrorBoundary } from './ui/ErrorBoundary';
import { NETWORK } from './chain/config';
import './index.css';
import './ui/aurora.css';

document.documentElement.dataset.net = NETWORK;
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary><App /></ErrorBoundary>
  </StrictMode>,
);
