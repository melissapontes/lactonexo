/**
 * Gera supabase/instalar.sql: o script único que se cola no SQL Editor do Supabase.
 * = esquema (server/sql/001) + funções de sync (002) + catálogo padrão + camada do Supabase.
 * Rodar de novo é seguro (tudo é "if not exists" / "create or replace").
 *   npm run supabase:sql
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { uuidDeTexto } from '../src/lib/uuid';
import { ANTIBIOTICOS_PADRAO, CATEGORIAS_ANIMAL, CATEGORIAS_CABRA, MICRORGANISMOS_PADRAO } from '../src/modules/mastite/constantes';
import { REGRAS_PADRAO, idRegraPadrao } from '../src/modules/mastite/regras-padrao';

const q = (s: string) => `'${s.replace(/'/g, "''")}'`;
const ler = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

const itens: string[] = [];
for (const [tipo, nomes] of [
  ['microrganismo', MICRORGANISMOS_PADRAO],
  ['antibiotico', ANTIBIOTICOS_PADRAO],
  ['categoria', [...CATEGORIAS_ANIMAL, ...CATEGORIAS_CABRA]],
] as const) {
  nomes.forEach((nome, i) => itens.push(`(${q(uuidDeTexto(`catalogo:${tipo}:${nome}`))}::uuid, ${q(tipo)}, ${q(nome)}, ${i + 1})`));
}
const regras = REGRAS_PADRAO.map((r) => `(${q(idRegraPadrao(r.tipo))}::uuid, ${q(r.tipo)}, ${q(JSON.stringify(r.parametros))}::jsonb)`);

const catalogo = `
-- Itens padrão de catálogo e regras, com os MESMOS ids que o app cria offline (src/lib/uuid.ts → uuidDeTexto).
create or replace function lx_garantir_catalogo(p_org uuid) returns void
language sql security definer set search_path = public as $$
  insert into catalogo_item (id, organizacao_id, tipo, nome, ordem, ativo, atualizado_por)
  select id, p_org, tipo, nome, ordem, true, 'sistema' from (values
    ${itens.join(',\n    ')}
  ) v(id, tipo, nome, ordem)
  on conflict (id) do nothing;
  insert into regra (id, organizacao_id, modulo, tipo, parametros, ativa, atualizado_por)
  select id, p_org, 'mastite', tipo, parametros, true, 'sistema' from (values
    ${regras.join(',\n    ')}
  ) v(id, tipo, parametros)
  on conflict (id) do nothing;
$$;
`;

const sql = [
  '-- LactoNexo · instalação no Supabase. ARQUIVO GERADO por scripts/gerar-sql-supabase.ts: não edite à mão.',
  '-- Cole tudo no SQL Editor do Supabase e clique em Run. Pode rodar de novo sem perder dados.',
  '',
  ler('server/sql/001_esquema.sql'),
  ler('server/sql/002_sync.sql'),
  catalogo,
  ler('supabase/camada-supabase.sql'),
].join('\n');

writeFileSync(new URL('../supabase/instalar.sql', import.meta.url), sql);
console.log(`supabase/instalar.sql gerado (${sql.length} bytes, ${itens.length} itens de catálogo, ${regras.length} regras).`);
