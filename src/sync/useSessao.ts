import { useEffect, useState } from 'react';
import { carregarSessao, ouvirSessao, sessaoAtual, type Sessao } from './sessao';

export function useSessao() {
  const [s, setS] = useState<Sessao | null | undefined>(() => sessaoAtual() ?? undefined);
  const [erro, setErro] = useState<Error | null>(null);
  useEffect(() => {
    const parar = ouvirSessao(setS);
    carregarSessao().then(setS, (e: unknown) => setErro(e instanceof Error ? e : new Error(String(e))));
    return () => {
      parar();
    };
  }, []);
  // Falha ao ler o banco do aparelho: vai para a tela de erro (LimiteErro), nunca tela branca.
  if (erro) throw erro;
  return s;
}
