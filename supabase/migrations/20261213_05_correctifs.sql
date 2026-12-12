-- Correctifs du conseiller de sécurité.
alter function public.norm(text) set search_path = public;
revoke execute on function public.agent_on(text) from public, anon, authenticated;
-- Les fonctions is_* / my_* restent exécutables par anon : les règles RLS publiques (ex. lecture des médecins) les utilisent.

-- La fonction d'inscription (clé de service) doit pouvoir rattacher un compte à sa fiche médecin.
create or replace function public.doctors_guard() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if not is_admin() and coalesce(auth.role(), '') <> 'service_role' then new.user_id := old.user_id; new.published := old.published; end if;
  new.updated_at := now();
  return new;
end $$;
revoke execute on function public.doctors_guard() from public, anon, authenticated;
