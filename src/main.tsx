import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import './chain/keys';
import App from './App.tsx';
import { ErrorBoundary } from './ui/ErrorBoundary';
import { NETWORK } from './chain/config';
import { SingleTab } from './ui/singleTab';
import { AdminPage } from './ui/admin';
import { guardStorage } from './chain/storageGuard';
import './index.css';
import './ui/aurora.css';
import './ui/unify.css';

guardStorage();
const isAdmin = /\/admin\/?$/.test(location.pathname) || location.hash === '#admin';
document.documentElement.dataset.net = NETWORK;
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>{isAdmin ? <AdminPage /> : <SingleTab><App /></SingleTab>}</ErrorBoundary>
  </StrictMode>,
);
