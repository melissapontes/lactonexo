import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import type { TipoCatalogo } from '../db/tipos';
import { itensCatalogo } from '../modules/mastite/dados';
import { salvar } from '../sync/mutacoes';
import { CampoAuto } from './Campos';

/** Lista editável. O texto é salvo exatamente como digitado; itens desativados somem das escolhas, mas os registros antigos continuam. */
export function EditorCatalogo({ tipo, titulo }: { tipo: TipoCatalogo; titulo: string }) {
  const itens = useLiveQuery(() => itensCatalogo(tipo, true), [tipo]);
  const [novo, setNovo] = useState('');
  return (
    <details className="cartao catalogo">
      <summary className="catalogo-titulo">
        <span>{titulo}</span>
        <span className="contagem">{itens?.filter((i) => i.ativo).length ?? 0}</span>
      </summary>
      <ul className="catalogo-lista">
        {itens?.map((i) => (
          <li key={i.id} className={i.ativo ? '' : 'desativado'}>
            <div style={{ flex: 1, minWidth: 0 }}>
              <CampoAuto tabela="catalogo_item" id={i.id} campo="nome" valor={i.nome} rotulo={i.ativo ? 'Nome' : 'Nome (desativado)'} rotuloOculto obrigatorio />
            </div>
            <button type="button" className="botao botao-pequeno" onClick={() => void salvar('catalogo_item', { id: i.id, ativo: !i.ativo })}>
              {i.ativo ? 'Desativar' : 'Reativar'}
            </button>
          </li>
        ))}
      </ul>
      <form
        className="form-incluir-linha"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!novo.trim()) return;
          await salvar('catalogo_item', { tipo, nome: novo.trim(), ordem: (itens?.length ?? 0) + 1, ativo: true });
          setNovo('');
        }}
      >
        <label className="campo">
          Novo item
          <input value={novo} onChange={(e) => setNovo(e.target.value)} autoComplete="off" />
        </label>
        <button type="submit" className="botao botao-primario botao-circulo" aria-label="Adicionar à lista" title="Adicionar à lista" disabled={!novo.trim()}>
          <span aria-hidden="true">✓</span>
        </button>
      </form>
    </details>
  );
}
