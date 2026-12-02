import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { LimiteErro } from './components/ErroTela';
import { ouvirErrosGlobais } from './lib/relatoErros';
import './theme/tema.css';
import './theme/componentes.css';
import './theme/fontes.css';

ouvirErrosGlobais();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <LimiteErro>
      <App />
    </LimiteErro>
  </StrictMode>,
);
