import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { Portal } from './components/Portal';
import { routeOf } from './route';
import './theme.css';

document.documentElement.dataset.theme = localStorage.getItem('theme') === 'light' ? 'light' : 'dark';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {routeOf(location.pathname) === 'painel' ? <App /> : <Portal />}
  </StrictMode>,
);
