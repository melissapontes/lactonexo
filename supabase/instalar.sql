-- LactoNexo · instalação no Supabase. ARQUIVO GERADO por scripts/gerar-sql-supabase.ts: não edite à mão.
-- Cole tudo no SQL Editor do Supabase e clique em Run. Pode rodar de novo sem perder dados.

-- LactoNexo · esquema do servidor (PostgreSQL 15+; compatível com Supabase).
-- O servidor é a fonte da verdade. Cada tabela sincronizada tem as mesmas colunas do cliente (src/db/tipos.ts)
-- mais `propriedade_id` (calculada no servidor para tabelas filhas) e `versao` (sequência global, usada como cursor).

create extension if not exists pgcrypto;

create sequence if not exists sync_seq;

create table if not exists organizacao (
  id uuid primary key default gen_random_uuid(),
  nome text not null,
  criado_em timestamptz not null default now()
);

-- Colunas comuns, repetidas em cada tabela (ver tipos.ts → Registro).
--   id, organizacao_id, criado_em, atualizado_em, atualizado_por, versao, excluido_em, propriedade_id

create table if not exists usuario (
  id uuid primary key,
  organizacao_id uuid not null references organizacao(id),
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  atualizado_por text,
  versao bigint not null default nextval('sync_seq'),
  excluido_em timestamptz,
  propriedade_id uuid,
  nome text not null,
  email text not null,
  perfil text not null check (perfil in ('admin', 'veterinario')),
  crmv text,
  ativo boolean not null default true,
  senha_hash text -- só no servidor; nunca vai para o cliente
);
create unique index if not exists usuario_email on usuario (lower(email));
-- Professor e aluno: o professor cria alunos nas fazendas que ele criou; o aluno troca a senha temporária no 1º acesso.
alter table usuario add column if not exists professor boolean not null default false;
alter table usuario add column if not exists trocar_senha boolean not null default false;
alter table usuario drop constraint if exists usuario_perfil_check;
alter table usuario add constraint usuario_perfil_check check (perfil in ('admin', 'veterinario', 'aluno'));

create table if not exists propriedade (
  id uuid primary key, organizacao_id uuid not null references organizacao(id),
  criado_em timestamptz not null default now(), atualizado_em timestamptz not null default now(), atualizado_por text,
  versao bigint not null default nextval('sync_seq'), excluido_em timestamptz, propriedade_id uuid,
  nome text not null,
  proprietario_nome text, proprietario_telefone text, proprietario_email text,
  municipio text, uf text, observacoes text
);

create table if not exists atribuicao (
  id uuid primary key, organizacao_id uuid not null references organizacao(id),
  criado_em timestamptz not null default now(), atualizado_em timestamptz not null default now(), atualizado_por text,
  versao bigint not null default nextval('sync_seq'), excluido_em timestamptz, propriedade_id uuid,
  usuario_id uuid not null
);
create index if not exists atribuicao_usuario on atribuicao (usuario_id, propriedade_id);
-- Grupo de trabalho da propriedade: quem cria é o "dono" e dá acesso a outros usuários ("membro").
alter table atribuicao add column if not exists papel text not null default 'membro';
do $$ begin
  alter table atribuicao add constraint atribuicao_papel check (papel in ('dono', 'membro'));
exception when duplicate_object then null; end $$;

create table if not exists animal (
  id uuid primary key, organizacao_id uuid not null references organizacao(id),
  criado_em timestamptz not null default now(), atualizado_em timestamptz not null default now(), atualizado_por text,
  versao bigint not null default nextval('sync_seq'), excluido_em timestamptz, propriedade_id uuid,
  identificacao text not null, raca text, categoria text, data_ultimo_parto date, ativo boolean not null default true
);
-- Espécie do animal: 'vaca' (4 tetos) ou 'cabra' (2 tetos). Vazio = vaca.
alter table animal add column if not exists especie text;

create table if not exists visita (
  id uuid primary key, organizacao_id uuid not null references organizacao(id),
  criado_em timestamptz not null default now(), atualizado_em timestamptz not null default now(), atualizado_por text,
  versao bigint not null default nextval('sync_seq'), excluido_em timestamptz, propriedade_id uuid,
  data date not null, veterinario_id text, instituicao text, status text not null default 'em_campo'
);

create table if not exists visita_animal (
  id uuid primary key, organizacao_id uuid not null references organizacao(id),
  criado_em timestamptz not null default now(), atualizado_em timestamptz not null default now(), atualizado_por text,
  versao bigint not null default nextval('sync_seq'), excluido_em timestamptz, propriedade_id uuid,
  visita_id uuid not null, animal_id uuid not null, ordem integer not null
);

create table if not exists conduta (
  id uuid primary key, organizacao_id uuid not null references organizacao(id),
  criado_em timestamptz not null default now(), atualizado_em timestamptz not null default now(), atualizado_por text,
  versao bigint not null default nextval('sync_seq'), excluido_em timestamptz, propriedade_id uuid,
  visita_animal_id uuid not null, teto text, tipo text not null, produto text, dose text, periodo text,
  data_revisita date, alerta_origem_id uuid, observacao text
);

create table if not exists foto (
  id uuid primary key, organizacao_id uuid not null references organizacao(id),
  criado_em timestamptz not null default now(), atualizado_em timestamptz not null default now(), atualizado_por text,
  versao bigint not null default nextval('sync_seq'), excluido_em timestamptz, propriedade_id uuid,
  dono_tabela text not null, dono_id uuid not null, legenda text,
  largura integer, altura integer, bytes integer, envio text, bytes_enviados integer
);

create table if not exists catalogo_item (
  id uuid primary key, organizacao_id uuid not null references organizacao(id),
  criado_em timestamptz not null default now(), atualizado_em timestamptz not null default now(), atualizado_por text,
  versao bigint not null default nextval('sync_seq'), excluido_em timestamptz, propriedade_id uuid,
  tipo text not null, nome text not null, ordem integer not null default 0, ativo boolean not null default true
);

create table if not exists regra (
  id uuid primary key, organizacao_id uuid not null references organizacao(id),
  criado_em timestamptz not null default now(), atualizado_em timestamptz not null default now(), atualizado_por text,
  versao bigint not null default nextval('sync_seq'), excluido_em timestamptz, propriedade_id uuid,
  modulo text not null, tipo text not null, parametros jsonb not null default '{}', ativa boolean not null default true
);

create table if not exists alerta (
  id uuid primary key, organizacao_id uuid not null references organizacao(id),
  criado_em timestamptz not null default now(), atualizado_em timestamptz not null default now(), atualizado_por text,
  versao bigint not null default nextval('sync_seq'), excluido_em timestamptz, propriedade_id uuid,
  regra_id uuid, animal_id uuid not null, teto text, visita_id uuid, mensagem text, status text not null default 'aberto'
);

create table if not exists conflito (
  id uuid primary key default gen_random_uuid(), organizacao_id uuid not null references organizacao(id),
  criado_em timestamptz not null default now(), atualizado_em timestamptz not null default now(), atualizado_por text,
  versao bigint not null default nextval('sync_seq'), excluido_em timestamptz, propriedade_id uuid,
  tabela text not null, registro_id uuid not null, campo text not null,
  valor_vencedor jsonb, valor_perdedor jsonb, autor_vencedor text, autor_perdedor text,
  status text not null default 'pendente'
);

create table if not exists exame_teto (
  id uuid primary key, organizacao_id uuid not null references organizacao(id),
  criado_em timestamptz not null default now(), atualizado_em timestamptz not null default now(), atualizado_por text,
  versao bigint not null default nextval('sync_seq'), excluido_em timestamptz, propriedade_id uuid,
  visita_animal_id uuid not null, posicao text, linha integer not null, tamis text, cmt text
);

create table if not exists amostra (
  id uuid primary key, organizacao_id uuid not null references organizacao(id),
  criado_em timestamptz not null default now(), atualizado_em timestamptz not null default now(), atualizado_por text,
  versao bigint not null default nextval('sync_seq'), excluido_em timestamptz, propriedade_id uuid,
  visita_id uuid not null, numero_tubo text not null, tipo text not null, data_coleta date, linha_laudo integer
);

create table if not exists amostra_origem (
  id uuid primary key, organizacao_id uuid not null references organizacao(id),
  criado_em timestamptz not null default now(), atualizado_em timestamptz not null default now(), atualizado_por text,
  versao bigint not null default nextval('sync_seq'), excluido_em timestamptz, propriedade_id uuid,
  amostra_id uuid not null, exame_teto_id uuid not null
);

create table if not exists cultura (
  id uuid primary key, organizacao_id uuid not null references organizacao(id),
  criado_em timestamptz not null default now(), atualizado_em timestamptz not null default now(), atualizado_por text,
  versao bigint not null default nextval('sync_seq'), excluido_em timestamptz, propriedade_id uuid,
  amostra_id uuid not null, data_resultado date, microrganismo_id uuid, sem_crescimento boolean not null default false, observacao text
);

create table if not exists antibiograma (
  id uuid primary key, organizacao_id uuid not null references organizacao(id),
  criado_em timestamptz not null default now(), atualizado_em timestamptz not null default now(), atualizado_por text,
  versao bigint not null default nextval('sync_seq'), excluido_em timestamptz, propriedade_id uuid,
  visita_id uuid not null, rotulo_microrganismo text not null, data date
);

create table if not exists antibiograma_amostra (
  id uuid primary key, organizacao_id uuid not null references organizacao(id),
  criado_em timestamptz not null default now(), atualizado_em timestamptz not null default now(), atualizado_por text,
  versao bigint not null default nextval('sync_seq'), excluido_em timestamptz, propriedade_id uuid,
  antibiograma_id uuid not null, amostra_id uuid not null
);

create table if not exists antibiograma_resultado (
  id uuid primary key, organizacao_id uuid not null references organizacao(id),
  criado_em timestamptz not null default now(), atualizado_em timestamptz not null default now(), atualizado_por text,
  versao bigint not null default nextval('sync_seq'), excluido_em timestamptz, propriedade_id uuid,
  antibiograma_id uuid not null, antibiotico_id uuid not null, resultado text not null, ordem integer not null default 0
);

-- Índices de cursor e de acesso por propriedade.
do $$
declare t text;
begin
  foreach t in array array['usuario','propriedade','atribuicao','animal','visita','visita_animal','conduta','foto',
    'catalogo_item','regra','alerta','conflito','exame_teto','amostra','amostra_origem','cultura','antibiograma',
    'antibiograma_amostra','antibiograma_resultado'] loop
    execute format('create index if not exists %I on %I (versao)', t || '_versao', t);
    execute format('create index if not exists %I on %I (propriedade_id, versao)', t || '_prop_versao', t);
    -- Quem cadastrou o registro (definido pelo servidor): cada um só exclui o que cadastrou; professor exclui tudo que vê.
    execute format('alter table %I add column if not exists criado_por uuid', t);
  end loop;
end $$;

-- ---------- Controle de sync, sessão e auditoria (não sincronizam) ----------

create table if not exists sync_operacao (
  op_id uuid primary key,
  usuario_id uuid not null,
  tabela text not null,
  registro_id uuid not null,
  hlc text not null,
  versao_base bigint not null default 0,
  campos jsonb not null, -- guarda o que o aparelho enviou, mesmo o que perdeu: nada se perde
  recebida_em timestamptz not null default now()
);

-- Último carimbo de cada campo: base da regra "por campo, última edição vence".
create table if not exists campo_versao (
  tabela text not null,
  registro_id uuid not null,
  campo text not null,
  hlc text not null,
  usuario_id uuid not null,
  versao bigint not null,
  primary key (tabela, registro_id, campo)
);

create table if not exists auditoria (
  id bigserial primary key,
  quando timestamptz not null default now(),
  usuario_id uuid,
  op_id uuid,
  tabela text not null,
  registro_id uuid not null,
  campo text not null,
  valor_anterior jsonb,
  valor_novo jsonb,
  aplicado boolean not null
);
create index if not exists auditoria_registro on auditoria (tabela, registro_id, quando);

create table if not exists sessao_renovacao (
  id uuid primary key default gen_random_uuid(),
  usuario_id uuid not null references usuario(id),
  token_hash text not null unique,
  criado_em timestamptz not null default now(),
  expira_em timestamptz not null,
  revogado_em timestamptz
);

create table if not exists foto_arquivo (
  foto_id uuid primary key,
  tipo text not null,
  bytes_total integer not null,
  bytes_recebidos integer not null default 0,
  dados bytea not null default ''::bytea,
  completo boolean not null default false,
  atualizado_em timestamptz not null default now()
);

-- LactoNexo · funções de sincronização. Rodam iguais no Supabase (chamadas por RPC).
--
-- Regra de conflito (documentada em docs/sync.md):
--   * Por campo, vence o carimbo HLC mais recente.
--   * Todo valor recebido fica em sync_operacao e auditoria, inclusive o que perdeu.
--   * Se o mesmo campo foi alterado por OUTRA pessoa depois da versão que o aparelho conhecia,
--     e o campo é clínico, cria-se um registro em `conflito` para os vets revisarem.
--   * Exclusão contra edição concorrente de outra pessoa: a edição vence e o registro continua.

create or replace function sync_tabelas() returns text[] language sql immutable as $$
  select array['usuario','propriedade','atribuicao','animal','visita','visita_animal','conduta','foto',
    'catalogo_item','regra','alerta','conflito','exame_teto','amostra','amostra_origem','cultura','antibiograma',
    'antibiograma_amostra','antibiograma_resultado']
$$;

-- Tabelas da organização inteira (não pertencem a uma propriedade).
create or replace function sync_tabelas_org() returns text[] language sql immutable as $$
  select array['usuario','catalogo_item','regra']
$$;

-- Campos clínicos: sobrescrita concorrente por outra pessoa gera conflito para revisão.
create or replace function sync_campo_clinico(p_tabela text, p_campo text) returns boolean language sql immutable as $$
  select (p_tabela, p_campo) in (
    ('exame_teto','tamis'), ('exame_teto','cmt'), ('exame_teto','posicao'),
    ('cultura','microrganismo_id'), ('cultura','sem_crescimento'),
    ('antibiograma','rotulo_microrganismo'), ('antibiograma_resultado','resultado'),
    ('conduta','tipo'), ('conduta','produto'), ('conduta','dose'), ('conduta','periodo'), ('conduta','data_revisita'),
    ('animal','identificacao'), ('amostra','numero_tubo')
  ) or p_campo = 'excluido_em'
$$;

-- Propriedade a que um registro pertence (pelos pais). null = tabela da organização ou pai ainda não chegou.
create or replace function sync_propriedade_de(p_tabela text, p_dados jsonb) returns uuid
language plpgsql stable as $$
declare v uuid;
begin
  case p_tabela
    when 'propriedade' then return (p_dados->>'id')::uuid;
    when 'animal', 'visita', 'atribuicao' then return (p_dados->>'propriedade_id')::uuid;
    when 'visita_animal', 'amostra', 'antibiograma' then
      select propriedade_id into v from visita where id = (p_dados->>'visita_id')::uuid;
    when 'conduta', 'exame_teto' then
      select propriedade_id into v from visita_animal where id = (p_dados->>'visita_animal_id')::uuid;
    when 'amostra_origem', 'cultura' then
      select propriedade_id into v from amostra where id = (p_dados->>'amostra_id')::uuid;
    when 'antibiograma_amostra', 'antibiograma_resultado' then
      select propriedade_id into v from antibiograma where id = (p_dados->>'antibiograma_id')::uuid;
    when 'alerta' then
      select propriedade_id into v from animal where id = (p_dados->>'animal_id')::uuid;
    when 'foto', 'conflito' then
      declare t text := coalesce(p_dados->>'dono_tabela', p_dados->>'tabela');
              rid uuid := coalesce(p_dados->>'dono_id', p_dados->>'registro_id')::uuid;
      begin
        if not t = any(sync_tabelas()) or t = any(sync_tabelas_org()) then return null; end if;
        execute format('select propriedade_id from %I where id = $1', t) into v using rid;
      end;
    else
      return null;
  end case;
  return v;
end $$;

create or replace function sync_hlc_servidor() returns text language sql stable as $$
  select lpad((floor(extract(epoch from clock_timestamp()) * 1000))::bigint::text, 15, '0') || '-00000-servidor'
$$;

-- Acesso a uma propriedade = fazer parte do grupo dela (dono ou membro). O perfil admin NÃO vê as propriedades
-- dos outros: ele só administra o que é da organização (catálogo e regras). p_admin fica por compatibilidade.
create or replace function sync_tem_acesso(p_usuario uuid, p_admin boolean, p_propriedade uuid) returns boolean
language sql stable as $$
  select exists (
    select 1 from atribuicao a
    where a.usuario_id = p_usuario and a.propriedade_id = p_propriedade and a.excluido_em is null)
$$;

create or replace function sync_eh_dono(p_usuario uuid, p_propriedade uuid) returns boolean
language sql stable as $$
  select exists (
    select 1 from atribuicao a
    where a.usuario_id = p_usuario and a.propriedade_id = p_propriedade and a.papel = 'dono' and a.excluido_em is null)
$$;

-- Quem pode dar acesso a quem: aluno não dá acesso a ninguém; só professor dá acesso a aluno.
create or replace function sync_pode_dar_acesso(p_quem uuid, p_alvo uuid) returns boolean
language sql stable as $$
  select coalesce((select perfil <> 'aluno' from usuario where id = p_quem), false)
     and (coalesce((select perfil <> 'aluno' from usuario where id = p_alvo), true)
          or coalesce((select professor from usuario where id = p_quem), false))
$$;

-- Quem cadastrou o registro: coluna criado_por; para registros antigos, quem mandou a primeira operação
-- (e, na propriedade, o dono).
create or replace function sync_criador(p_tabela text, p_id uuid, p_atual jsonb) returns uuid
language sql stable as $$
  select coalesce(
    (p_atual->>'criado_por')::uuid,
    (select o.usuario_id from sync_operacao o where o.tabela = p_tabela and o.registro_id = p_id order by o.recebida_em limit 1),
    case when p_tabela = 'propriedade' then
      (select a.usuario_id from atribuicao a where a.propriedade_id = p_id and a.papel = 'dono' and a.excluido_em is null limit 1) end)
$$;

create or replace function sync_pode_excluir(p_quem uuid, p_criador uuid) returns boolean
language sql stable as $$
  select coalesce(p_criador = p_quem, false)
      or (exists (select 1 from usuario where id = p_quem and professor and perfil <> 'aluno')
          and not exists (select 1 from usuario where id = p_criador and professor and perfil <> 'aluno'))
$$;

/**
 * Recebe um lote de operações do aparelho. Idempotente: op_id já recebido é aceito sem reaplicar.
 * Retorna { aceitas: [op_id], rejeitadas: [{op_id, motivo}], adiadas: [op_id], hlc_servidor }.
 * "adiadas" = o registro pai ainda não chegou; o aparelho reenvia depois.
 */
create or replace function sync_push(p_usuario uuid, p_ops jsonb) returns jsonb
language plpgsql as $$
declare
  u usuario%rowtype;
  op jsonb;
  v_op uuid;
  v_tab text;
  v_id uuid;
  v_hlc text;
  v_base bigint;
  v_campos jsonb;
  v_atual jsonb;
  v_novo jsonb;
  v_k text;
  v_val jsonb;
  cv record;
  v_conc boolean;
  v_aplicados text[];
  v_seq bigint;
  v_prop uuid;
  v_outra uuid;
  v_cols text;
  v_admin boolean;
  aceitas jsonb := '[]';
  rejeitadas jsonb := '[]';
  adiadas jsonb := '[]';
begin
  -- Serializa as gravações: garante que o cursor (versao) nunca "pule" uma transação ainda aberta.
  perform pg_advisory_xact_lock(7311);

  select * into u from usuario where id = p_usuario and ativo and excluido_em is null;
  if not found then raise exception 'Usuário inválido ou inativo'; end if;
  v_admin := u.perfil = 'admin';

  for op in select value from jsonb_array_elements(p_ops) loop
    v_op := (op->>'op_id')::uuid;
    if exists (select 1 from sync_operacao where op_id = v_op) then
      aceitas := aceitas || to_jsonb(v_op);
      continue;
    end if;

    begin
      v_tab := op->>'tabela';
      v_id := (op->>'registro_id')::uuid;
      v_hlc := op->>'hlc';
      v_base := coalesce((op->>'versao_base')::bigint, 0);
      if v_tab is null or not v_tab = any(sync_tabelas()) then raise exception 'Tabela desconhecida: %', v_tab; end if;
      if v_hlc is null then raise exception 'Operação sem HLC'; end if;

      -- Campos que o aparelho nunca define.
      v_campos := (op->'campos') - 'id' - 'versao' - 'organizacao_id' - 'senha_hash' - 'atualizado_por' - 'criado_por';
      if v_tab not in ('animal', 'visita', 'atribuicao') then v_campos := v_campos - 'propriedade_id'; end if;
      if v_tab = 'usuario' and not v_admin then raise exception 'Sem permissão para alterar usuários'; end if;
      -- Professor, aluno e troca de senha só mudam pelas funções próprias, nunca pelo aparelho.
      if v_tab = 'usuario' then v_campos := v_campos - 'perfil' - 'professor' - 'trocar_senha'; end if;
      if v_tab = 'regra' and not v_admin then raise exception 'Sem permissão para alterar %', v_tab; end if;
      if v_tab = 'atribuicao' then
        -- Só o dono da propriedade mexe no grupo, e só em membros: o papel nunca vem do aparelho.
        v_campos := v_campos - 'papel';
        if exists (select 1 from atribuicao where id = v_id and papel = 'dono') then
          raise exception 'O responsável pela propriedade não pode ser alterado';
        end if;
        if exists (select 1 from atribuicao where id = v_id) then v_campos := v_campos - 'usuario_id' - 'propriedade_id'; end if;
      end if;

      execute format('select to_jsonb(t) from %I t where id = $1', v_tab) into v_atual using v_id;
      -- Aluno só trabalha nas fazendas em que o professor o colocou: não cadastra propriedade.
      if v_tab = 'propriedade' and v_atual is null and u.perfil = 'aluno' then
        raise exception 'Aluno não cadastra propriedade';
      end if;
      -- Um animal e uma visita pertencem a uma só propriedade: depois de criados, não mudam de propriedade.
      if v_tab in ('animal', 'visita') and v_atual is not null then v_campos := v_campos - 'propriedade_id'; end if;
      v_novo := coalesce(v_atual, jsonb_build_object('id', v_id, 'criado_em', coalesce(v_campos->>'criado_em', now()::text), 'criado_por', p_usuario));
      v_campos := v_campos - 'criado_em';
      v_aplicados := '{}';

      -- Registro excluído por outra pessoa enquanto este aparelho editava: a edição vence.
      if v_atual is not null and v_atual->>'excluido_em' is not null and not v_campos ? 'excluido_em' then
        select * into cv from campo_versao where tabela = v_tab and registro_id = v_id and campo = 'excluido_em';
        if found and cv.versao > v_base and cv.usuario_id <> p_usuario then
          v_novo := jsonb_set(v_novo, '{excluido_em}', 'null');
          v_aplicados := v_aplicados || 'excluido_em';
          insert into conflito (organizacao_id, tabela, registro_id, campo, valor_vencedor, valor_perdedor, autor_vencedor, autor_perdedor)
          values (u.organizacao_id, v_tab, v_id, 'excluido_em', 'null', v_atual->'excluido_em', p_usuario::text, cv.usuario_id::text);
        end if;
      end if;

      for v_k, v_val in select key, value from jsonb_each(v_campos) loop
        if v_k = 'atualizado_em' then continue; end if;
        select * into cv from campo_versao where tabela = v_tab and registro_id = v_id and campo = v_k;
        v_conc := found and cv.versao > v_base and cv.usuario_id <> p_usuario
                  and (v_atual -> v_k) is distinct from v_val;

        -- Exclusão contra edição concorrente de outra pessoa: não exclui.
        if v_k = 'excluido_em' and v_val <> 'null'::jsonb and exists (
             select 1 from campo_versao c
             where c.tabela = v_tab and c.registro_id = v_id and c.campo <> 'excluido_em'
               and c.versao > v_base and c.usuario_id <> p_usuario) then
          insert into conflito (organizacao_id, tabela, registro_id, campo, valor_vencedor, valor_perdedor, autor_vencedor, autor_perdedor)
          values (u.organizacao_id, v_tab, v_id, 'excluido_em', 'null', v_val, null, p_usuario::text);
          insert into auditoria (usuario_id, op_id, tabela, registro_id, campo, valor_anterior, valor_novo, aplicado)
          values (p_usuario, v_op, v_tab, v_id, v_k, v_atual -> v_k, v_val, false);
          continue;
        end if;

        if not found or v_hlc > cv.hlc then
          insert into auditoria (usuario_id, op_id, tabela, registro_id, campo, valor_anterior, valor_novo, aplicado)
          values (p_usuario, v_op, v_tab, v_id, v_k, v_atual -> v_k, v_val, true);
          if v_conc and sync_campo_clinico(v_tab, v_k) then
            insert into conflito (organizacao_id, tabela, registro_id, campo, valor_vencedor, valor_perdedor, autor_vencedor, autor_perdedor)
            values (u.organizacao_id, v_tab, v_id, v_k, v_val, v_atual -> v_k, p_usuario::text, cv.usuario_id::text);
          end if;
          v_novo := jsonb_set(v_novo, array[v_k], v_val, true);
          v_aplicados := v_aplicados || v_k;
        else
          -- Chegou depois, mas é mais antigo: não aplica, fica registrado.
          insert into auditoria (usuario_id, op_id, tabela, registro_id, campo, valor_anterior, valor_novo, aplicado)
          values (p_usuario, v_op, v_tab, v_id, v_k, v_atual -> v_k, v_val, false);
          if v_conc and sync_campo_clinico(v_tab, v_k) then
            insert into conflito (organizacao_id, tabela, registro_id, campo, valor_vencedor, valor_perdedor, autor_vencedor, autor_perdedor)
            values (u.organizacao_id, v_tab, v_id, v_k, v_atual -> v_k, v_val, cv.usuario_id::text, p_usuario::text);
          end if;
        end if;
      end loop;

      if v_atual is null or array_length(v_aplicados, 1) > 0 then
        v_prop := sync_propriedade_de(v_tab, v_novo);
        if v_prop is null and not v_tab = any(sync_tabelas_org()) then
          raise exception using errcode = 'LX001', message = 'Registro pai ainda não sincronizado';
        end if;
        if v_prop is not null and v_tab <> 'propriedade' and not sync_tem_acesso(p_usuario, v_admin, v_prop) then
          raise exception 'Sem permissão nesta propriedade';
        end if;
        -- A visita só recebe animais da propriedade dela.
        if v_tab = 'visita_animal' and v_atual is null then
          select propriedade_id into v_outra from animal where id = (v_novo->>'animal_id')::uuid;
          if not found then
            raise exception using errcode = 'LX001', message = 'Registro pai ainda não sincronizado';
          end if;
          if v_outra is distinct from v_prop then
            raise exception 'Este animal é de outra propriedade e não pode entrar nesta visita';
          end if;
        end if;
        if v_tab = 'propriedade' and v_atual is not null and not sync_tem_acesso(p_usuario, v_admin, v_prop) then
          raise exception 'Sem permissão nesta propriedade';
        end if;
        if v_tab = 'atribuicao' and not sync_eh_dono(p_usuario, v_prop) then
          raise exception 'Só o responsável pela propriedade altera quem tem acesso';
        end if;
        if v_tab = 'atribuicao' and v_novo->>'excluido_em' is null
           and not sync_pode_dar_acesso(p_usuario, (v_novo->>'usuario_id')::uuid) then
          raise exception 'Sem permissão para dar acesso a esta pessoa';
        end if;
        -- Exclusão: cada um só exclui o que cadastrou. Professor também exclui o que outros cadastraram no que ele vê,
        -- menos o que outro professor cadastrou. A fazenda inteira só quem a criou exclui.
        if v_tab in ('propriedade', 'animal', 'visita', 'conduta', 'foto', 'antibiograma_resultado')
           and v_atual is not null and 'excluido_em' = any(v_aplicados) and v_novo->>'excluido_em' is not null
           and not (case when v_tab = 'propriedade' then coalesce(sync_criador(v_tab, v_id, v_atual) = p_usuario, false)
                         else sync_pode_excluir(p_usuario, sync_criador(v_tab, v_id, v_atual)) end) then
          raise exception 'Você só exclui o que cadastrou';
        end if;

        if v_tab = 'atribuicao' and v_atual is null then v_novo := v_novo || '{"papel": "membro"}'; end if;
        v_seq := nextval('sync_seq');
        v_novo := v_novo || jsonb_build_object(
          'versao', v_seq, 'organizacao_id', u.organizacao_id, 'propriedade_id', v_prop,
          'atualizado_por', p_usuario::text,
          'atualizado_em', coalesce(v_campos->>'atualizado_em', now()::text));

        select string_agg(quote_ident(column_name), ', ' order by ordinal_position) into v_cols
        from information_schema.columns
        where table_schema = current_schema() and table_name = v_tab and column_name <> 'id';

        execute format(
          'insert into %1$I select * from jsonb_populate_record(null::%1$I, $1) '
          'on conflict (id) do update set (%2$s) = (select %2$s from jsonb_populate_record(null::%1$I, $1))',
          v_tab, v_cols) using v_novo;

        insert into campo_versao (tabela, registro_id, campo, hlc, usuario_id, versao)
        select v_tab, v_id, c, v_hlc, p_usuario, v_seq from unnest(v_aplicados) c
        on conflict (tabela, registro_id, campo) do update
          set hlc = excluded.hlc, usuario_id = excluded.usuario_id, versao = excluded.versao;

        -- Quem cria uma propriedade é o dono dela (admin também).
        if v_tab = 'propriedade' and v_atual is null then
          insert into atribuicao (id, organizacao_id, usuario_id, propriedade_id, papel, atualizado_por, versao)
          values (gen_random_uuid(), u.organizacao_id, p_usuario, v_id, 'dono', p_usuario::text, nextval('sync_seq'));
        end if;
      end if;

      insert into sync_operacao (op_id, usuario_id, tabela, registro_id, hlc, versao_base, campos)
      values (v_op, p_usuario, v_tab, v_id, v_hlc, v_base, op->'campos');
      aceitas := aceitas || to_jsonb(v_op);
    exception
      when sqlstate 'LX001' then
        adiadas := adiadas || to_jsonb(v_op);
      when others then
        rejeitadas := rejeitadas || jsonb_build_object('op_id', v_op, 'motivo', sqlerrm);
    end;
  end loop;

  -- Conflitos novos ganham versão (para o pull) e a propriedade do registro.
  update conflito c set propriedade_id = sync_propriedade_de('conflito', to_jsonb(c)), versao = nextval('sync_seq')
  where c.criado_em = now(); -- now() = início desta transação: só os conflitos criados agora

  return jsonb_build_object('aceitas', aceitas, 'rejeitadas', rejeitadas, 'adiadas', adiadas, 'hlc_servidor', sync_hlc_servidor());
end $$;

/**
 * Devolve o que mudou desde o cursor, só do que o usuário pode ver.
 * p_propriedade: download completo de uma propriedade ("Baixar para visita").
 */
create or replace function sync_pull(p_usuario uuid, p_cursor bigint, p_limite integer default 500, p_propriedade uuid default null)
returns jsonb language plpgsql stable as $$
declare
  u usuario%rowtype;
  v_sql text;
  v_res jsonb;
  v_max bigint;
  v_n integer;
begin
  select * into u from usuario where id = p_usuario and ativo and excluido_em is null;
  if not found then raise exception 'Usuário inválido ou inativo'; end if;
  if p_propriedade is not null and not sync_tem_acesso(p_usuario, u.perfil = 'admin', p_propriedade) then
    raise exception 'Sem permissão nesta propriedade';
  end if;

  select string_agg(format(
    'select %L as tabela, t.versao, to_jsonb(t) - ''senha_hash'' as registro from %I t where t.versao > $1 and t.organizacao_id = $2 and %s',
    t,
    t,
    case
      -- Usuários: só o próprio e quem divide alguma propriedade com ele.
      when t = 'usuario' then case when p_propriedade is null then
        '(t.id = $3 or t.id in (select a2.usuario_id from atribuicao a1 join atribuicao a2 on a2.propriedade_id = a1.propriedade_id '
        'where a1.usuario_id = $3 and a1.excluido_em is null and a2.excluido_em is null))' else 'false' end
      when t = any(sync_tabelas_org()) then case when p_propriedade is null then 'true' else 'false' end
      when p_propriedade is not null then 't.propriedade_id = $4'
      else 't.propriedade_id in (select a.propriedade_id from atribuicao a where a.usuario_id = $3 and a.excluido_em is null)'
    end), ' union all ')
  into v_sql
  from unnest(sync_tabelas()) t;

  execute format(
    'select coalesce(jsonb_agg(jsonb_build_object(''tabela'', x.tabela, ''registro'', x.registro) order by x.versao), ''[]''), max(x.versao), count(*) '
    'from (select * from (%s) u order by versao limit %s) x', v_sql, p_limite)
  into v_res, v_max, v_n
  using coalesce(p_cursor, 0), u.organizacao_id, p_usuario, p_propriedade;

  return jsonb_build_object(
    'mudancas', v_res,
    'cursor', coalesce(v_max, coalesce(p_cursor, 0))::text,
    'tem_mais', v_n >= p_limite);
end $$;

-- Propriedades criadas antes dos grupos de trabalho ganham dono: quem enviou a criação (ou a última edição).
do $$
declare r record; v_dono uuid;
begin
  for r in select p.id, p.organizacao_id, p.atualizado_por from propriedade p
           where not exists (select 1 from atribuicao a where a.propriedade_id = p.id and a.papel = 'dono') loop
    select o.usuario_id into v_dono from sync_operacao o
    where o.tabela = 'propriedade' and o.registro_id = r.id order by o.recebida_em limit 1;
    if v_dono is null and r.atualizado_por ~ '^[0-9a-f-]{36}$' then
      select id into v_dono from usuario where id = r.atualizado_por::uuid;
    end if;
    continue when v_dono is null;
    update atribuicao set papel = 'dono', versao = nextval('sync_seq'), atualizado_em = now()
    where propriedade_id = r.id and usuario_id = v_dono and excluido_em is null;
    if not found then
      insert into atribuicao (id, organizacao_id, usuario_id, propriedade_id, papel, atualizado_por, versao)
      values (gen_random_uuid(), r.organizacao_id, v_dono, r.id, 'dono', 'sistema', nextval('sync_seq'));
    end if;
  end loop;
end $$;

-- Registros de antes da coluna criado_por: preenche com quem mandou a primeira operação (propriedade: o dono).
do $$
declare t text;
begin
  foreach t in array array['propriedade', 'animal', 'visita', 'conduta', 'foto', 'antibiograma_resultado'] loop
    execute format(
      'update %1$I r set criado_por = sync_criador(%1$L, r.id, ''{}''::jsonb), versao = nextval(''sync_seq'') '
      'where r.criado_por is null and sync_criador(%1$L, r.id, ''{}''::jsonb) is not null', t);
  end loop;
end $$;


-- Itens padrão de catálogo e regras, com os MESMOS ids que o app cria offline (src/lib/uuid.ts → uuidDeTexto).
create or replace function lx_garantir_catalogo(p_org uuid) returns void
language sql security definer set search_path = public as $$
  insert into catalogo_item (id, organizacao_id, tipo, nome, ordem, ativo, atualizado_por)
  select id, p_org, tipo, nome, ordem, true, 'sistema' from (values
    ('170ae832-56a9-5dd3-9748-d6a80c596171'::uuid, 'microrganismo', 'Staphylococcus aureus', 1),
    ('7014aefc-5a37-5469-b331-106a9e387497'::uuid, 'microrganismo', 'Staphylococcus spp.', 2),
    ('c270f5eb-a390-54ec-8176-70e160983b52'::uuid, 'microrganismo', 'Streptococcus spp.', 3),
    ('669229d5-86a2-5842-a0c8-8d5b62318420'::uuid, 'microrganismo', 'Streptococcus aureus', 4),
    ('cabc776d-2113-5662-b917-7bdf03b780dc'::uuid, 'antibiotico', 'Tetraciclina', 1),
    ('ae54d7aa-0b19-5ed9-9869-5ae013f8172f'::uuid, 'antibiotico', 'Penicilina', 2),
    ('ef7449cc-a816-545d-8eb1-f23629240987'::uuid, 'antibiotico', 'Amoxicilina', 3),
    ('adacc9ca-938a-5b8d-ae6d-c7f88e694a43'::uuid, 'antibiotico', 'Ciprofloxacina', 4),
    ('04463be4-870e-58f1-8110-f986db1f68c3'::uuid, 'antibiotico', 'Ceftriaxona', 5),
    ('e429d9d6-a4fb-56bf-9bca-25b0d3e80ab9'::uuid, 'antibiotico', 'Amicacina', 6),
    ('6791666a-d7b3-51af-a9c7-0a1c7b379c21'::uuid, 'antibiotico', 'Oxacilina', 7),
    ('29b03ddb-1838-5514-bb94-d2190cf43682'::uuid, 'categoria', 'Vaca em lactação', 1),
    ('f641eda5-09c1-5b00-9a8f-76f7782e845a'::uuid, 'categoria', 'Vaca seca', 2),
    ('f0b5899f-582b-5bc2-865a-f7151848a148'::uuid, 'categoria', 'Novilha', 3),
    ('e23050e5-cb9f-5014-b311-706f91b78b0e'::uuid, 'categoria', 'Bezerra', 4),
    ('57bd290d-2cdb-5b3c-8fa9-3cf378215baa'::uuid, 'categoria', 'Cabra em lactação', 5),
    ('dc53a6fb-4a62-5c88-864c-257de10e3522'::uuid, 'categoria', 'Cabra seca', 6),
    ('77eb0476-b2ab-5033-b358-f10c65406061'::uuid, 'categoria', 'Cabrita', 7)
  ) v(id, tipo, nome, ordem)
  on conflict (id) do nothing;
  insert into regra (id, organizacao_id, modulo, tipo, parametros, ativa, atualizado_por)
  select id, p_org, 'mastite', tipo, parametros, true, 'sistema' from (values
    ('d9925b78-ca69-5acf-951f-4dbaa4e5c731'::uuid, 'cmt_consecutivo', '{"grau_minimo":"++","visitas":2}'::jsonb),
    ('ed05945d-93dd-5de2-97bd-3f375d050ebc'::uuid, 'agente_recorrente', '{"vezes":2,"ultimas_visitas":3}'::jsonb),
    ('970762cf-a9ba-5380-b6a7-6b4948da7d7a'::uuid, 'resistencia', '{"incluir_intermediario":false}'::jsonb),
    ('08754792-417c-5b67-a606-16801255ca3d'::uuid, 'revisita', '{"grau_minimo":"+++","dias":7}'::jsonb)
  ) v(id, tipo, parametros)
  on conflict (id) do nothing;
$$;

-- ============================================================================
-- LactoNexo · camada do Supabase (vem depois de 001_esquema.sql e 002_sync.sql).
--
-- Segurança:
--   * Todas as tabelas do schema public ficam com RLS ligado e SEM políticas: a chave pública (anon) e os
--     usuários logados não leem nem gravam tabela nenhuma diretamente pela API REST.
--   * Cada propriedade tem um grupo (tabela atribuicao): o dono (quem criou) e os membros a quem ele deu acesso.
--     Só quem está no grupo vê e altera a propriedade e tudo dentro dela. Nem o admin vê as dos outros.
--   * O app só fala com o banco por funções (security definer), que pegam o usuário de auth.uid():
--       app_perfil()                      → dados do usuário logado
--       app_sync_push(p_ops)              → envia operações (mesma regra de conflito do servidor próprio)
--       app_sync_pull(p_cursor, …)        → baixa só o que o usuário pode ver
--       app_equipe / app_adicionar_membro / app_remover_membro → grupo de trabalho da propriedade
--       app_adicionar_aluno              → professor põe aluno na fazenda que ele criou (o usuário novo é criado
--                                          pela função de servidor api/alunos.ts, que tem a chave secreta)
--       app_senha_trocada                → o aluno já trocou a senha temporária
--   * Professor: coluna usuario.professor, marcada só no SQL Editor. Aluno: perfil 'aluno', vem do app_metadata
--     (que só a chave secreta grava). Aluno não dá acesso a ninguém; só professor dá acesso a aluno.
--   * As funções internas (sync_push/sync_pull com p_usuario) não podem ser chamadas pela API.
--   * Fotos: bucket privado "fotos"; cada arquivo só pode ser gravado/lido por quem tem acesso à propriedade.
-- ============================================================================

-- ---------- Usuário do app = usuário do Supabase Auth ----------

create or replace function lx_organizacao_padrao() returns uuid
language plpgsql security definer set search_path = public as $$
declare v uuid;
begin
  select id into v from organizacao order by criado_em limit 1;
  if v is null then
    insert into organizacao (nome) values ('LactoNexo') returning id into v;
    perform lx_garantir_catalogo(v);
  end if;
  return v;
end $$;

create or replace function lx_liberar_email(p_email text, p_novo uuid) returns void
language sql security definer set search_path = public as $$
  update usuario set email = email || '#removido-' || id, ativo = false, excluido_em = coalesce(excluido_em, now()),
    versao = nextval('sync_seq'), atualizado_em = now(), atualizado_por = 'sistema'
  where lower(email) = lower(p_email) and id <> p_novo and not exists (select 1 from auth.users a where a.id = usuario.id)
$$;

-- O primeiro usuário vira administrador; os seguintes entram como veterinários da mesma organização.
create or replace function lx_criar_usuario(p_id uuid, p_email text, p_meta jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare v_org uuid := lx_organizacao_padrao();
begin
  -- Usuário apagado no painel e criado de novo com o mesmo e-mail: o cadastro antigo fica inativo
  -- (o histórico continua apontando para ele) e libera o e-mail para o novo.
  perform lx_liberar_email(p_email, p_id);
  insert into usuario (id, organizacao_id, nome, email, perfil, crmv, atualizado_por)
  values (
    p_id, v_org,
    coalesce(nullif(p_meta->>'nome', ''), nullif(p_meta->>'name', ''), split_part(p_email, '@', 1)),
    p_email,
    case when exists (select 1 from usuario where perfil = 'admin' and excluido_em is null) then 'veterinario' else 'admin' end,
    nullif(p_meta->>'crmv', ''),
    'sistema')
  on conflict (id) do nothing;
end $$;

create or replace function lx_auth_novo_usuario() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform lx_criar_usuario(new.id, new.email, coalesce(new.raw_user_meta_data, '{}'::jsonb));
  -- Aluno criado pelo professor (app_metadata só é gravado com a chave secreta, nunca pelo próprio usuário).
  if new.raw_app_meta_data->>'lx_perfil' = 'aluno' then
    update usuario set perfil = 'aluno', professor = false, trocar_senha = true,
      versao = nextval('sync_seq'), atualizado_em = now(), atualizado_por = 'sistema'
    where id = new.id;
  end if;
  return new;
end $$;

-- Usuário apagado no painel: o cadastro fica inativo e o e-mail fica livre para ser usado de novo.
create or replace function lx_auth_usuario_apagado() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  update usuario set email = email || '#removido-' || id, ativo = false, excluido_em = coalesce(excluido_em, now()),
    versao = nextval('sync_seq'), atualizado_em = now(), atualizado_por = 'sistema'
  where id = old.id and ativo;
  return old;
end $$;

drop trigger if exists lx_auth_usuario_apagado on auth.users;
create trigger lx_auth_usuario_apagado after delete on auth.users
  for each row execute function lx_auth_usuario_apagado();

drop trigger if exists lx_auth_novo_usuario on auth.users;
create trigger lx_auth_novo_usuario after insert on auth.users
  for each row execute function lx_auth_novo_usuario();

-- Usuários criados no painel antes deste script também ganham cadastro (o mais antigo vira admin).
do $$
declare r record;
begin
  for r in select id, email, raw_user_meta_data from auth.users order by created_at loop
    perform lx_criar_usuario(r.id, r.email, coalesce(r.raw_user_meta_data, '{}'::jsonb));
  end loop;
end $$;

-- ---------- Funções chamadas pelo app ----------

create or replace function app_perfil() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', id, 'nome', nome, 'email', email, 'perfil', perfil, 'organizacao_id', organizacao_id,
    'professor', professor and perfil <> 'aluno', 'trocar_senha', trocar_senha)
  from usuario where id = auth.uid() and ativo and excluido_em is null
$$;

create or replace function app_sync_push(p_ops jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Sessão expirada' using errcode = '28000'; end if;
  if jsonb_typeof(p_ops) <> 'array' or jsonb_array_length(p_ops) > 500 then raise exception 'Lote inválido'; end if;
  return sync_push(auth.uid(), p_ops);
end $$;

create or replace function app_sync_pull(p_cursor bigint default 0, p_limite integer default 500, p_propriedade uuid default null)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Sessão expirada' using errcode = '28000'; end if;
  return sync_pull(auth.uid(), coalesce(p_cursor, 0), least(greatest(coalesce(p_limite, 500), 1), 1000), p_propriedade);
end $$;

-- ---------- Grupo de trabalho da propriedade (precisa de internet) ----------

-- Quem tem acesso à propriedade. Só para quem faz parte do grupo.
create or replace function app_equipe(p_propriedade uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not sync_tem_acesso(auth.uid(), false, p_propriedade) then raise exception 'Sem permissão nesta propriedade'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('usuario_id', u.id, 'nome', u.nome, 'email', u.email, 'papel', a.papel, 'aluno', u.perfil = 'aluno')
                     order by a.papel = 'membro', u.nome)
    from atribuicao a join usuario u on u.id = a.usuario_id
    where a.propriedade_id = p_propriedade and a.excluido_em is null and u.ativo and u.excluido_em is null), '[]'::jsonb);
end $$;

-- O dono dá acesso (ver, cadastrar, editar e excluir dados da propriedade) a outro usuário do app, pelo e-mail.
create or replace function app_adicionar_membro(p_propriedade uuid, p_email text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_u usuario%rowtype; v_org uuid;
begin
  perform pg_advisory_xact_lock(7311);
  if not sync_eh_dono(auth.uid(), p_propriedade) then raise exception 'Só o responsável pela propriedade dá acesso a outras pessoas.'; end if;
  select * into v_u from usuario where lower(email) = lower(trim(p_email)) and ativo and excluido_em is null;
  if not found then raise exception 'Não há usuário do LactoNexo com esse e-mail.'; end if;
  if sync_tem_acesso(v_u.id, false, p_propriedade) then return app_equipe(p_propriedade); end if;
  if exists (select 1 from usuario where id = auth.uid() and perfil = 'aluno') then raise exception 'Aluno não dá acesso a outras pessoas.'; end if;
  if not sync_pode_dar_acesso(auth.uid(), v_u.id) then raise exception 'Só professores adicionam alunos.'; end if;
  select organizacao_id into v_org from propriedade where id = p_propriedade;
  insert into atribuicao (id, organizacao_id, usuario_id, propriedade_id, papel, atualizado_por, versao)
  values (gen_random_uuid(), v_org, v_u.id, p_propriedade, 'membro', auth.uid()::text, nextval('sync_seq'));
  return app_equipe(p_propriedade);
end $$;

-- O dono tira o acesso de um membro. O dono não pode ser removido.
create or replace function app_remover_membro(p_propriedade uuid, p_usuario uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  perform pg_advisory_xact_lock(7311);
  if not sync_eh_dono(auth.uid(), p_propriedade) then raise exception 'Só o responsável pela propriedade tira o acesso de outras pessoas.'; end if;
  update atribuicao set excluido_em = now(), atualizado_em = now(), atualizado_por = auth.uid()::text, versao = nextval('sync_seq')
  where propriedade_id = p_propriedade and usuario_id = p_usuario and papel = 'membro' and excluido_em is null;
  return app_equipe(p_propriedade);
end $$;

-- ---------- Professor e aluno (precisa de internet) ----------

-- O professor põe um aluno na fazenda que ELE criou. Chamada pelo app (via api/alunos.ts) com o login do professor:
--   e-mail sem cadastro → {situacao: 'criar'} (a função de servidor cria o usuário e chama de novo);
--   e-mail com cadastro → o aluno entra no grupo da fazenda → {situacao: 'associado' | 'ja_tinha', equipe}.
create or replace function app_adicionar_aluno(p_propriedade uuid, p_email text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_eu usuario%rowtype; v_u usuario%rowtype; v_org uuid; v_email text := lower(trim(coalesce(p_email, '')));
begin
  perform pg_advisory_xact_lock(7311);
  select * into v_eu from usuario where id = auth.uid() and ativo and excluido_em is null;
  if not found or not v_eu.professor or v_eu.perfil = 'aluno' then raise exception 'Só professores adicionam alunos.'; end if;
  if not sync_eh_dono(v_eu.id, p_propriedade) then raise exception 'Só o professor que criou a fazenda adiciona alunos nela.'; end if;
  if v_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then raise exception 'E-mail inválido.'; end if;
  select * into v_u from usuario where lower(email) = v_email and ativo and excluido_em is null;
  if not found then return jsonb_build_object('situacao', 'criar'); end if;
  -- Garantia: usuário recém-criado como aluno (app_metadata) que ainda não está em fazenda nenhuma.
  if v_u.perfil <> 'aluno'
     and exists (select 1 from auth.users a where a.id = v_u.id and a.raw_app_meta_data->>'lx_perfil' = 'aluno')
     and not exists (select 1 from atribuicao where usuario_id = v_u.id) then
    update usuario set perfil = 'aluno', professor = false, trocar_senha = true,
      versao = nextval('sync_seq'), atualizado_em = now(), atualizado_por = 'sistema'
    where id = v_u.id;
  end if;
  if sync_tem_acesso(v_u.id, false, p_propriedade) then
    return jsonb_build_object('situacao', 'ja_tinha', 'equipe', app_equipe(p_propriedade));
  end if;
  select organizacao_id into v_org from propriedade where id = p_propriedade;
  insert into atribuicao (id, organizacao_id, usuario_id, propriedade_id, papel, atualizado_por, versao)
  values (gen_random_uuid(), v_org, v_u.id, p_propriedade, 'membro', auth.uid()::text, nextval('sync_seq'));
  return jsonb_build_object('situacao', 'associado', 'equipe', app_equipe(p_propriedade));
end $$;

-- O usuário trocou a senha (no 1º acesso ou no Perfil): não pede mais a troca.
create or replace function app_senha_trocada() returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Sessão expirada' using errcode = '28000'; end if;
  update usuario set trocar_senha = false, versao = nextval('sync_seq'), atualizado_em = now(), atualizado_por = auth.uid()::text
  where id = auth.uid() and trocar_senha;
  return app_perfil();
end $$;

-- Pode gravar/ler o arquivo da foto? (nome do arquivo no bucket = id da foto)
create or replace function lx_pode_foto(p_nome text) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare v_id uuid; v_admin boolean;
begin
  begin
    v_id := p_nome::uuid;
  exception when others then
    return false;
  end;
  select perfil = 'admin' into v_admin from usuario where id = auth.uid() and ativo and excluido_em is null;
  if v_admin is null then return false; end if;
  return exists (select 1 from foto f where f.id = v_id and sync_tem_acesso(auth.uid(), v_admin, f.propriedade_id));
end $$;

-- ---------- Relato de erros do app (diagnóstico; o usuário nunca vê) ----------

-- Quando uma tela do app quebra, o app guarda o erro e manda para cá na próxima vez que tiver sinal.
-- Para ver: select * from erro_app order by criado_em desc limit 50;
create table if not exists erro_app (
  id bigserial primary key,
  usuario_id uuid,
  criado_em timestamptz not null default now(),
  ocorrido_em timestamptz,
  onde text,
  erro text,
  pilha text,
  navegador text,
  versao text
);

create or replace function app_registrar_erro(p jsonb) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then return; end if;
  -- Limite simples para não encher a tabela: 100 relatos por usuário por dia.
  if (select count(*) from erro_app where usuario_id = auth.uid() and criado_em > now() - interval '1 day') >= 100 then return; end if;
  insert into erro_app (usuario_id, ocorrido_em, onde, erro, pilha, navegador, versao)
  values (
    auth.uid(),
    case when (p->>'quando') ~ '^\d{4}-\d{2}-\d{2}T' then (p->>'quando')::timestamptz end,
    left(p->>'onde', 500), left(p->>'erro', 2000), left(p->>'pilha', 8000), left(p->>'navegador', 500), left(p->>'versao', 50)
  );
end $$;

-- ---------- Permissões: só as funções do app ficam expostas ----------

do $$
declare t record; f record;
begin
  for t in select tablename from pg_tables where schemaname = 'public' loop
    execute format('alter table public.%I enable row level security', t.tablename);
    execute format('revoke all on table public.%I from anon, authenticated', t.tablename);
  end loop;
  execute 'revoke all on sequence public.sync_seq from anon, authenticated';
  execute 'revoke all on sequence public.erro_app_id_seq from anon, authenticated';
  for f in
    select p.oid::regprocedure as assinatura from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.prokind = 'f'
      and p.proname not in ('app_perfil', 'app_sync_push', 'app_sync_pull', 'app_equipe', 'app_adicionar_membro', 'app_remover_membro', 'app_registrar_erro',
                            'app_adicionar_aluno', 'app_senha_trocada')
  loop
    execute format('revoke execute on function %s from public, anon, authenticated', f.assinatura);
  end loop;
end $$;

-- Usadas pelas políticas do Storage (rodam como o usuário logado).
grant execute on function lx_pode_foto(text) to authenticated;
revoke execute on function app_perfil() from public, anon;
revoke execute on function app_sync_push(jsonb) from public, anon;
revoke execute on function app_sync_pull(bigint, integer, uuid) from public, anon;
grant execute on function app_perfil() to authenticated;
grant execute on function app_sync_push(jsonb) to authenticated;
grant execute on function app_sync_pull(bigint, integer, uuid) to authenticated;
revoke execute on function app_equipe(uuid) from public, anon;
revoke execute on function app_adicionar_membro(uuid, text) from public, anon;
revoke execute on function app_remover_membro(uuid, uuid) from public, anon;
grant execute on function app_equipe(uuid) to authenticated;
grant execute on function app_adicionar_membro(uuid, text) to authenticated;
grant execute on function app_remover_membro(uuid, uuid) to authenticated;
revoke execute on function app_adicionar_aluno(uuid, text) from public, anon;
revoke execute on function app_senha_trocada() from public, anon;
grant execute on function app_adicionar_aluno(uuid, text) to authenticated;
grant execute on function app_senha_trocada() to authenticated;
revoke execute on function app_registrar_erro(jsonb) from public, anon;
grant execute on function app_registrar_erro(jsonb) to authenticated;

-- ---------- Fotos no Storage ----------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('fotos', 'fotos', false, 15728640, array['image/jpeg', 'image/png', 'image/webp', 'image/heic'])
on conflict (id) do update set public = false;

drop policy if exists "lx fotos ler" on storage.objects;
drop policy if exists "lx fotos enviar" on storage.objects;
drop policy if exists "lx fotos substituir" on storage.objects;
create policy "lx fotos ler" on storage.objects for select to authenticated
  using (bucket_id = 'fotos' and public.lx_pode_foto(name));
create policy "lx fotos enviar" on storage.objects for insert to authenticated
  with check (bucket_id = 'fotos' and public.lx_pode_foto(name));
create policy "lx fotos substituir" on storage.objects for update to authenticated
  using (bucket_id = 'fotos' and public.lx_pode_foto(name))
  with check (bucket_id = 'fotos' and public.lx_pode_foto(name));

-- ---------- Professores ----------
-- Para marcar um professor (rode no SQL Editor, trocando o e-mail):
--   update usuario set professor = true, versao = nextval('sync_seq') where lower(email) = 'email.do.professor@exemplo.com';
