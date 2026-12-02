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
