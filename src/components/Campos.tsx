import { useEffect, useRef, useState } from 'react';
import type { TabelaSync } from '../db/tipos';
import { salvar } from '../sync/mutacoes';
import { CampoData } from './CampoData';

interface PropsCampo {
  tabela: TabelaSync;
  id: string;
  campo: string;
  valor: string | undefined | null;
  rotulo: string;
  tipo?: 'text' | 'tel' | 'email' | 'date';
  inputMode?: React.HTMLAttributes<HTMLInputElement>['inputMode'];
  lista?: string[];
  obrigatorio?: boolean;
  /** Rótulo só para leitores de tela (ex.: listas em que repetir "Nome" em cada item polui). */
  rotuloOculto?: boolean;
}

/** Campo de texto com salvamento automático (ao parar de digitar e ao sair do campo). */
export function CampoAuto({ tabela, id, campo, valor, rotulo, tipo = 'text', inputMode, lista, obrigatorio, rotuloOculto }: PropsCampo) {
  const [v, setV] = useState(valor ?? '');
  const ultimo = useRef(valor ?? '');
  const timer = useRef<number>();
  const listaId = lista ? `lista-${tabela}-${campo}` : undefined;

  useEffect(() => {
    // Atualiza se outro aparelho/tela mudou o valor e o campo não está sendo editado.
    if (document.activeElement?.getAttribute('data-campo') !== `${id}:${campo}`) {
      setV(valor ?? '');
      ultimo.current = valor ?? '';
    }
  }, [valor, id, campo]);

  const gravar = (novo: string) => {
    window.clearTimeout(timer.current);
    const limpo = tipo === 'date' ? novo : novo.trim();
    if (limpo === ultimo.current) return;
    if (obrigatorio && !limpo) return;
    ultimo.current = limpo;
    void salvar(tabela, { id, [campo]: limpo || undefined });
  };

  if (tipo === 'date') {
    return (
      <CampoData
        rotulo={rotulo}
        valor={v}
        obrigatorio={obrigatorio}
        aoMudar={(novo) => {
          if (obrigatorio && !novo) return;
          setV(novo);
          gravar(novo);
        }}
      />
    );
  }

  return (
    <label className="campo">
      {rotuloOculto ? <span className="visualmente-oculto">{rotulo}</span> : rotulo}
      <input
        data-campo={`${id}:${campo}`}
        type={tipo}
        inputMode={inputMode}
        value={v}
        list={listaId}
        required={obrigatorio}
        autoComplete="off"
        onChange={(e) => {
          setV(e.target.value);
          window.clearTimeout(timer.current);
          const novo = e.target.value;
          timer.current = window.setTimeout(() => gravar(novo), 600);
        }}
        onBlur={(e) => gravar(e.target.value)}
      />
      {lista && (
        <datalist id={listaId}>
          {lista.map((o) => (
            <option key={o} value={o} />
          ))}
        </datalist>
      )}
    </label>
  );
}

/** Grupo de botões grandes para escolher um valor (sem digitação). */
export function Escolha<T extends string>({
  rotulo,
  opcoes,
  valor,
  aoEscolher,
  rotuloOpcao = (o) => o,
  classe = '',
  testid,
}: {
  rotulo: string;
  opcoes: readonly T[];
  valor: T | null | undefined;
  aoEscolher: (v: T) => void;
  rotuloOpcao?: (o: T) => string;
  classe?: string;
  testid?: string;
}) {
  return (
    <div className={`escolha ${classe}`} role="radiogroup" aria-label={rotulo} data-testid={testid}>
      {opcoes.map((o) => (
        <button
          key={o}
          type="button"
          role="radio"
          aria-checked={valor === o}
          className={`botao escolha-op ${valor === o ? 'marcado' : ''}`}
          data-valor={o}
          onClick={() => aoEscolher(o)}
        >
          {rotuloOpcao(o)}
        </button>
      ))}
    </div>
  );
}

/**
 * Lista curta de opções como botões (no lugar da roleta do iPhone), com o rótulo no estilo dos campos.
 * Com `podeLimpar`, tocar de novo na opção marcada desmarca (valor vazio).
 */
export function CampoEscolha<T extends string>({
  rotulo,
  opcoes,
  valor,
  aoEscolher,
  rotuloOpcao,
  podeLimpar,
  classe = '',
  testid,
}: {
  rotulo: string;
  opcoes: readonly T[];
  valor: T | null | undefined;
  aoEscolher: (v: T | '') => void;
  rotuloOpcao?: (o: T) => string;
  podeLimpar?: boolean;
  classe?: string;
  testid?: string;
}) {
  return (
    <div className="campo">
      <span aria-hidden="true">{rotulo}</span>
      <Escolha<T>
        rotulo={rotulo}
        opcoes={opcoes}
        valor={valor}
        rotuloOpcao={rotuloOpcao}
        aoEscolher={(o) => aoEscolher(podeLimpar && o === valor ? '' : o)}
        classe={`escolha-texto ${classe}`}
        testid={testid}
      />
    </div>
  );
}

/** Categorias ativas da lista; a do animal continua aparecendo mesmo se tiver sido desativada. */
export function opcoesCategoria(nomes: string[], atual?: string | null): string[] {
  return atual && !nomes.includes(atual) ? [...nomes, atual] : nomes;
}
