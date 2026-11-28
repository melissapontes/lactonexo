-- ============================================================================
-- LactoNexo · camada do Supabase (vem depois de 001_esquema.sql e 002_sync.sql).
--
-- Segurança:
--   * Todas as tabelas do schema public ficam com RLS ligado e SEM políticas: a chave pública (anon) e os
--     usuários logados não leem nem gravam tabela nenhuma diretamente pela API REST.
--   * O app só fala com o banco por 3 funções (security definer), que pegam o usuário de auth.uid():
--       app_perfil()                      → dados do usuário logado
--       app_sync_push(p_ops)              → envia operações (mesma regra de conflito do servidor próprio)
--       app_sync_pull(p_cursor, …)        → baixa só o que o usuário pode ver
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
  select jsonb_build_object('id', id, 'nome', nome, 'email', email, 'perfil', perfil, 'organizacao_id', organizacao_id)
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

-- ---------- Permissões: só as funções do app ficam expostas ----------

do $$
declare t record; f record;
begin
  for t in select tablename from pg_tables where schemaname = 'public' loop
    execute format('alter table public.%I enable row level security', t.tablename);
    execute format('revoke all on table public.%I from anon, authenticated', t.tablename);
  end loop;
  execute 'revoke all on sequence public.sync_seq from anon, authenticated';
  for f in
    select p.oid::regprocedure as assinatura from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.prokind = 'f'
      and p.proname not in ('app_perfil', 'app_sync_push', 'app_sync_pull')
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
