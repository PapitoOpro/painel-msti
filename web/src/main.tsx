import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { Cadastro } from './components/Cadastro';
import { Coordenacao } from './components/Coordenacao';
import { Desempenho } from './components/Desempenho';
import { Equipe } from './components/Equipe';
import { Novidades } from './components/Novidades';
import { Portal } from './components/Portal';
import { installPointerTracker } from './lib/pointer';
import { storedTheme } from './hooks/useTheme';
import { routeOf } from './route';
import './theme.css';

document.documentElement.dataset.theme = storedTheme();
installPointerTracker();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {{ painel: <App />, desempenho: <Desempenho />, equipe: <Equipe />, coordenacao: <Coordenacao />, cadastro: <Cadastro />, novidades: <Novidades />, portal: <Portal /> }[routeOf(location.pathname)]}
  </StrictMode>,
);
