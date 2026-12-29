import '@fontsource-variable/plus-jakarta-sans';
import './styles/index.css';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './App.jsx';
import { Toaster } from './components/ui.jsx';

const client = new QueryClient({ defaultOptions: { queries: { staleTime: 10_000, retry: (n, e) => n < 2 && (!e.status || e.status >= 500) } } });

createRoot(document.getElementById('root')).render(
  <StrictMode><QueryClientProvider client={client}><BrowserRouter><App /><Toaster /></BrowserRouter></QueryClientProvider></StrictMode>,
);
