# Correções de segurança: passo a passo para publicar

Siga **na ordem**. Faça os passos 3, 4, 5 e 6 **em sequência, no mesmo momento**: entre rodar a migração e publicar o site novo, o site antigo fica sem acesso aos dados (alguns minutos).

> Faça um backup antes: Supabase → Database → Backups.

---

## 1. Trocar as chaves que vazaram (urgente, faça hoje)

Estas chaves estavam escritas no código/repositório ou podiam ser lidas por qualquer pessoa:

| O quê | Onde estava | O que fazer |
|---|---|---|
| **Supabase service_role (legada)** | `scripts/migrations/migrate-old-to-new.mjs` | Supabase → Settings → **API Keys**: crie uma *Secret key* (`sb_secret_...`) se ainda não tiver. Depois de publicar as Edge Functions (passo 6), **desative as chaves legadas** (anon/service_role) na mesma tela. As funções já usam a chave nova automaticamente. |
| **EFI Bank: Client ID, Client Secret e certificado** | Migração SQL, tela `EfiSettings.tsx` e a função `efi-pay` (devolvia o certificado para qualquer um) | No painel da EFI, gere **novas credenciais e um novo certificado**. Depois cadastre pelo painel do P-CON (tela EFI). |
| **Mercado Pago: Access Token** | Tabela `payment_gateway_settings` (qualquer conta criada no Supabase conseguia ler) | No Mercado Pago, gere um **novo Access Token** e cadastre pelo painel do P-CON. |

Se o repositório está no GitHub, as chaves antigas continuam no histórico. Apagar o arquivo não resolve: o que resolve é **trocar a chave**.

---

## 2. Supabase Auth: bloquear cadastro e criar o admin

1. Supabase → **Authentication → Sign In / Providers** → desligue **"Allow new users to sign up"**.
   (Sem isso, qualquer pessoa cria uma conta. O banco não vai dar acesso a ela, mas é melhor fechar.)
2. **Authentication → Users → Add user**: crie o seu usuário admin com **email + senha forte** e marque *Auto Confirm*.

---

## 3. Rodar a migração no banco

Pelo terminal, na pasta do projeto:

```bash
supabase db push
```

Ou copie o conteúdo de `supabase/migrations/20261216230000_security_hardening.sql` e rode no **SQL Editor**.

Depois, ainda no SQL Editor, cadastre o seu usuário como admin (troque o email):

```sql
insert into public.admin_users (user_id, email)
select id, email from auth.users where email = 'SEU_EMAIL_AQUI';
```

---

## 4. Segredo interno das funções

A migração criou um segredo no Vault. Para ver o valor:

```sql
select decrypted_secret from vault.decrypted_secrets where name = 'INTERNAL_FUNCTION_SECRET';
```

Copie o valor e configure:

```bash
supabase secrets set INTERNAL_FUNCTION_SECRET=COLE_O_VALOR_AQUI
# opcional, protege o webhook do WhatsApp:
supabase secrets set BTZAP_WEBHOOK_SECRET=$(openssl rand -hex 24)
```

Na **Vercel** (Settings → Environment Variables), adicione:

- `INTERNAL_FUNCTION_SECRET`: o mesmo valor acima
- `CRON_SECRET`: um valor aleatório novo (`openssl rand -hex 24`). A Vercel envia esse valor sozinha no cron.

---

## 5. Publicar as Edge Functions

```bash
supabase functions deploy
```

Confira em Supabase → Edge Functions → **Secrets** se existe `SUPABASE_SECRET_KEYS`. O Supabase cria esse valor quando você gera uma Secret key, e as funções passam a usá-lo no lugar da service_role antiga.

Se você configurou `BTZAP_WEBHOOK_SECRET`, abra a tela de WhatsApp do painel e clique para **reconfigurar o webhook** (ele passa a ser cadastrado com a chave).

---

## 6. Publicar o site

Faça commit e push para a Vercel publicar. Depois:

- **Desative as chaves legadas** do Supabase (passo 1).
- Se o `.env` já estava no git: `git rm --cached .env` e faça commit (ele só tem chaves públicas, mas não precisa ficar versionado).

---

## 7. Testar (10 minutos)

- [ ] Entrar no painel `/admin` com o email e a senha novos
- [ ] Abrir clientes, pagamentos e assinaturas (os dados aparecem)
- [ ] Em aba anônima: tentar `/dashboard` → volta para o login
- [ ] Portal do cliente `/cliente`: login, ver cobranças, gerar PIX
- [ ] Abrir um link de pagamento avulso `/pagar/...` e um de assinatura
- [ ] Abrir um contrato `/contrato/...` e um comprovante `/c/...`
- [ ] Formulário de indicação `/indicar`
- [ ] Na tela EFI/Mercado Pago do painel: salvar as **novas** credenciais e testar a conexão
- [ ] Fazer um PIX real de valor baixo e ver se dá baixa sozinho
- [ ] No dia seguinte, conferir se os lembretes automáticos de WhatsApp/email saíram

Se algo der errado com uma página pública, veja o console do navegador: o erro costuma dizer qual função RPC faltou.

---

## O que mudou (resumo técnico)

**Banco (RLS)**
- Todas as políticas antigas `USING (true)` foram removidas. Agora:
  - admin (`public.is_admin()`, tabela `admin_users`) tem acesso total
  - cliente do portal só lê os próprios dados (header `x-client-session` validado contra `client_sessions`)
  - visitante anônimo não lê nenhuma tabela. As páginas públicas usam RPCs que devolvem apenas o registro do link/ID acessado (`public_get_payment_link`, `public_get_subscription_checkout`, `public_get_contract`, `public_get_receipt`)
- Por padrão, o Postgres deixava qualquer um executar qualquer função. Agora o anon só executa as funções públicas listadas na migração.
- `confirm_partial_payment_by_tx` não marca mais nada como pago. `complete_payment_link` só conclui o link se o pagamento já estiver pago de verdade. `finalize_card_payment_attempt` não deixa aumentar valor nem mexer em cobrança de outro cliente.
- As RPCs administrativas (`register_manual_payment`, `advance_subscription_cycle`, `apply_partial_payment` etc.) recusam quem não é admin.

**Edge Functions**
- `client-auth-new`: removida a troca de senha só com `clientId` (agora exige admin). O link de redefinição só aponta para o domínio oficial. Senhas passam a usar PBKDF2 com salt; as antigas são convertidas no próximo login. Entrou rate limit em login, cadastro e recuperação de senha, e as sessões caem ao trocar a senha.
- `efi-webhook` e `mistic-webhook` consultam a EFI/Mistic antes de dar baixa (o corpo do webhook não é mais confiável).
- `efi-pay`: o proxy mTLS não usa mais o `Origin` da requisição (isso permitia roubar o certificado). O certificado nunca é devolvido ao navegador.
- `efi-pay` e `mercadopago`: ver e salvar configurações só como admin.
- `whatsapp-send`, `send-push-notification`, `whatsapp-auto-reminders`, `email-billing-reminder`, `btzap-setup` e `proposal-status-notification` passam a aceitar só admin ou chamada interna.
- `client-auth` (versão antiga) foi desativada.
- A baixa de assinatura/link é ignorada se o valor pago for menor que o valor esperado.

**Frontend**
- Login admin via Supabase Auth (email/senha). O `admin/admin123` e o `localStorage` não valem mais.
- Credenciais da EFI removidas do código.
- As páginas públicas usam as RPCs acima. O link avulso consulta o status a cada 8s em vez de usar realtime.

## Pontos que ficaram para você decidir

- **Storage** (bucket `contracts`): confira em Storage → Policies se o anônimo só tem **leitura**. Upload e exclusão devem ser só para admin.
- O WhatsApp de "acesso criado" envia a **senha do cliente em texto** (`Clients.tsx`). Funciona, mas o ideal seria enviar só o link de definir senha.
- `prepare_payment_link_payer` vincula o link a um cliente já existente pelo CPF. Quem tem o link e sabe o CPF de outra pessoa consegue ver o email cadastrado dela.
