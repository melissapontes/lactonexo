/**
 * Erro com texto já escrito para o usuário. Só esses textos aparecem na tela;
 * qualquer outro erro (rede, servidor, código) vira uma frase padrão, sem detalhe técnico.
 */
export class ErroParaUsuario extends Error {
  name = 'ErroParaUsuario';
}

export function textoErro(e: unknown, padrao: string): string {
  return e instanceof ErroParaUsuario ? e.message : padrao;
}
