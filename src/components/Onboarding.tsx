import { useState } from 'react';
import { APP } from '../config/app';
import { useInstalar } from '../lib/instalar';
import { Logo } from './Logo';
import './Onboarding.css';

const CHAVE_CONTINUAR = 'lactonexo:continuar-sem-instalar';

function IconeCompartilhar() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 3v12M7 8l5-5 5 5" />
      <path d="M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7" />
    </svg>
  );
}

function IconeAdicionar() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
      <rect x="3" y="3" width="18" height="18" rx="4" />
      <path d="M12 8v8M8 12h8" />
    </svg>
  );
}

/**
 * No iPhone/iPad sem instalar: tela de instalação guiada.
 * Safari e o app instalado têm bancos separados, e o iOS pode apagar dados de sites não instalados,
 * por isso o uso no navegador só é permitido com aviso explícito.
 */
export function Onboarding({ children }: { children: React.ReactNode }) {
  const { ios, instalado } = useInstalar();
  const [continuar, setContinuar] = useState(() => {
    try {
      return sessionStorage.getItem(CHAVE_CONTINUAR) === '1';
    } catch {
      return false;
    }
  });

  if (ios && !instalado && !continuar) {
    return (
      <main className="onb" data-testid="onboarding-ios">
        <div className="onb-topo">
          <Logo tamanho={72} />
          <h1>Instale o {APP.nome} no seu iPhone</h1>
          <p className="suave">Leva 10 segundos e é o que garante que o app funcione sem internet na fazenda.</p>
        </div>
        <ol className="onb-passos">
          <li>
            <span className="onb-num">1</span>
            <span>
              Toque em <strong>Compartilhar</strong> <span className="onb-icone"><IconeCompartilhar /></span> na barra
              do Safari (embaixo no iPhone, em cima no iPad).
            </span>
          </li>
          <li>
            <span className="onb-num">2</span>
            <span>
              Role e toque em <strong>Adicionar à Tela de Início</strong>{' '}
              <span className="onb-icone"><IconeAdicionar /></span>.
            </span>
          </li>
          <li>
            <span className="onb-num">3</span>
            <span>
              Toque em <strong>Adicionar</strong> e abra o {APP.nome} pelo ícone na tela de início.
            </span>
          </li>
        </ol>
        <p className="suave onb-nota">
          No Safari, o iPhone pode apagar os dados depois de alguns dias sem uso. Instalado, o {APP.nome} guarda tudo até
          sincronizar. Se usar outro navegador (Chrome, Edge), abra este endereço no Safari.
        </p>
        <button
          type="button"
          className="botao onb-continuar"
          onClick={() => {
            try {
              sessionStorage.setItem(CHAVE_CONTINUAR, '1');
            } catch {
              /* ignora */
            }
            setContinuar(true);
          }}
        >
          Só quero conhecer, sem instalar
        </button>
      </main>
    );
  }

  // Sem faixa no modo navegador: o convite pequeno e o menu ☰ continuam oferecendo a instalação.
  return <>{children}</>;
}
