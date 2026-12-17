-- Permite que as Edge Functions leiam o segredo interno direto do Vault,
-- sem precisar cadastrá-lo em Edge Functions → Secrets.
-- Só a service_role (usada pelas funções no servidor) pode executar.
CREATE OR REPLACE FUNCTION public.get_internal_function_secret()
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'INTERNAL_FUNCTION_SECRET' LIMIT 1;
$$;

REVOKE EXECUTE ON FUNCTION public.get_internal_function_secret() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_internal_function_secret() TO service_role;
