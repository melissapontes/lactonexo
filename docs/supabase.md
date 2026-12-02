# Supabase

O app fala com o Supabase direto do navegador, sem servidor próprio. Tudo fica no projeto
`eudnwiwzwbodnkitgsxl`. A API própria (`server/`) continua funcionando para testes e para o CI.

## Como funciona

| Parte | No Supabase |
| --- | --- |
| Tabelas | As mesmas de `server/sql/001_esquema.sql`, no schema `public`. |
| Regra de sync e conflito | As mesmas funções de `server/sql/002_sync.sql` (`sync_push`/`sync_pull`), sem mudança. |
| Login | Supabase Auth (e-mail e senha). Cada usuário do Auth ganha um cadastro em `usuario` automaticamente. O **primeiro** vira administrador (só altera catálogo e regras da organização); os seguintes entram como veterinários. |
| Acesso aos dados | **RLS ligado em todas as tabelas, sem políticas**: a chave pública não lê nem grava tabela nenhuma. O app só chama três funções, que pegam o usuário de `auth.uid()`: `app_perfil`, `app_sync_push`, `app_sync_pull`. As funções internas não podem ser chamadas pela API. |
| Quem vê o quê | Cada propriedade tem um **grupo de trabalho** (tabela `atribuicao`, coluna `papel`). Quem cria a propriedade é o **dono**; ele dá acesso a outros usuários pelo e-mail (em *Editar* → *Quem tem acesso*). Quem está no grupo vê, cadastra, edita e exclui animais, visitas e resultados da propriedade. Só o dono dá ou tira acesso e só ele exclui a propriedade. **Ninguém fora do grupo vê a propriedade, nem o administrador.** Cada usuário só vê o próprio cadastro e o das pessoas com quem divide alguma propriedade. |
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

Propriedades que já existiam antes dos grupos de trabalho ganham como dono quem as enviou ao servidor.

Edite `server/sql/*.sql` ou `supabase/camada-supabase.sql` e rode `npm run supabase:sql` para gerar de novo
`supabase/instalar.sql`. Depois cole o arquivo novo no SQL Editor.

## Professores e alunos

- **Professor** (`usuario.professor = true`, marcado só no SQL Editor) adiciona alunos nas fazendas que ele criou:
  Propriedade → Editar → Quem tem acesso → Adicionar aluno (nome, e-mail, senha temporária).
- O app chama `POST /api/alunos` (função da Vercel em `api/alunos.ts`). Ela pergunta ao banco
  (`app_adicionar_aluno`, com o login do professor) se pode; só então cria o login no Supabase Auth com a
  chave secreta e o banco põe o aluno no grupo da fazenda. Se o e-mail já tem cadastro, só associa (a senha não muda).
- **Aluno** (`perfil = 'aluno'`): no 1º acesso o app pede uma senha nova. Aluno não dá acesso a ninguém;
  só professor dá acesso a aluno (garantido em `app_adicionar_membro` e no `sync_push`).
- Qualquer usuário troca a senha em ☰ → Perfil.

Configuração (uma vez):
1. Vercel → Settings → Environment Variables: `SUPABASE_SECRET_KEY` = a chave secreta do Supabase
   (Project Settings → API Keys → Secret key, `sb_secret_…`, ou a antiga `service_role`). Redeploy.
   Essa chave nunca vai para o app; só a função de servidor a lê.
2. Colar o `supabase/instalar.sql` novo no SQL Editor.
3. Marcar os professores:
   `update usuario set professor = true, versao = nextval('sync_seq') where lower(email) in ('email1', 'email2');`
