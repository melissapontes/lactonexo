# Supabase

O app fala com o Supabase direto do navegador, sem servidor próprio. Tudo fica no projeto
`eudnwiwzwbodnkitgsxl`. A API própria (`server/`) continua funcionando para testes e para o CI.

## Como funciona

| Parte | No Supabase |
| --- | --- |
| Tabelas | As mesmas de `server/sql/001_esquema.sql`, no schema `public`. |
| Regra de sync e conflito | As mesmas funções de `server/sql/002_sync.sql` (`sync_push`/`sync_pull`), sem mudança. |
| Login | Supabase Auth (e-mail e senha). Cada usuário do Auth ganha um cadastro em `usuario` automaticamente. O **primeiro** vira administrador; os seguintes entram como veterinários. |
| Acesso aos dados | **RLS ligado em todas as tabelas, sem políticas**: a chave pública não lê nem grava tabela nenhuma. O app só chama três funções, que pegam o usuário de `auth.uid()`: `app_perfil`, `app_sync_push`, `app_sync_pull`. As funções internas não podem ser chamadas pela API. |
| Fotos | Bucket privado `fotos` no Storage. O arquivo tem o nome do id da foto e só quem tem acesso à propriedade grava ou lê. |
| Notificações push | Ainda não. Os avisos continuam na tela Avisos. (Precisa de uma função agendada no Supabase para enviar.) |

A chave `anon`/`publishable` vai no app e é pública por natureza. A `service_role`/`secret` **nunca** vai no código nem na Vercel.

## Instalar (uma vez)

1. **Banco**: no Supabase, abra *SQL Editor* → *New query*, cole todo o arquivo [`supabase/instalar.sql`](../supabase/instalar.sql) e clique em *Run*.
   Pode rodar de novo depois de uma atualização: nada é apagado.
2. **Cadastro aberto**: em *Authentication* → *Sign In / Providers*, desligue *Allow new users to sign up*.
   Assim só entra quem você criar.
3. **Usuários**: em *Authentication* → *Users* → *Add user* → *Create new user*, informe e-mail e senha e deixe
   *Auto Confirm User* marcado. O primeiro usuário criado é o administrador.
4. **Vercel**: em *Settings* → *Environment Variables* do projeto, crie (para Production e Preview):
   - `VITE_SUPABASE_URL` = `https://eudnwiwzwbodnkitgsxl.supabase.co`
   - `VITE_SUPABASE_ANON_KEY` = a chave `anon public` (ou `publishable`) de *Project Settings* → *API Keys*
   e faça um *Redeploy*. Sem essas variáveis o app continua funcionando só no aparelho.

## Dados que já estão no aparelho

Na primeira vez que alguém entra num aparelho que já tinha dados (modo só no aparelho), as alterações
pendentes são enviadas para o Supabase com esse usuário. Nada é perdido.

## Mudou o SQL?

Edite `server/sql/*.sql` ou `supabase/camada-supabase.sql` e rode `npm run supabase:sql` para gerar de novo
`supabase/instalar.sql`. Depois cole o arquivo novo no SQL Editor.
