import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { Cadastro } from './components/Cadastro';
import { Coordenacao } from './components/Coordenacao';
import { Desempenho } from './components/Desempenho';
import { Equipe } from './components/Equipe';
import { Portal } from './components/Portal';
import { routeOf } from './route';
import './theme.css';

document.documentElement.dataset.theme = localStorage.getItem('theme') === 'light' ? 'light' : 'dark';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {{ painel: <App />, desempenho: <Desempenho />, equipe: <Equipe />, coordenacao: <Coordenacao />, cadastro: <Cadastro />, portal: <Portal /> }[routeOf(location.pathname)]}
  </StrictMode>,
);
