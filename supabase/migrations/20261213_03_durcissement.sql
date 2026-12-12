-- Durcissement : écritures directes limitées au strict nécessaire.
create or replace function public.is_patient() returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles where id = auth.uid() and role = 'patient' and status = 'active');
$$;

-- Visio : les changements d'état passent par assign_visio / visio_state ; le patient peut seulement annuler.
drop policy if exists "visio: médecin affecté" on public.visio_requests;
drop policy if exists "visio: patient crée" on public.visio_requests;
create policy "visio: patient crée" on public.visio_requests for insert to authenticated
  with check (patient_id = auth.uid() and status = 'waiting' and is_patient() and char_length(reason) between 3 and 500);
create unique index if not exists visio_une_demande_active on public.visio_requests (patient_id) where status in ('waiting','assigned','incall');

-- Messages : patient actif ou médecin actif, vers un médecin publié.
drop policy if exists "messages: participants écrivent" on public.messages;
create policy "messages: participants écrivent" on public.messages for insert to authenticated
  with check (sender_id = auth.uid() and char_length(body) between 1 and 2000 and (
    (patient_id = auth.uid() and is_patient() and exists (select 1 from doctors d where d.id = doctor_id and d.published))
    or doctor_id = my_doctor_id()));

-- Agents : réglables par l'accueil / l'administration, pas par chaque médecin.
drop policy if exists "agents: staff modifie" on public.agent_settings;
create policy "agents: accueil modifie" on public.agent_settings for update to authenticated using (is_clinic()) with check (is_clinic());

-- Le code clinique n'est plus utilisé (les comptes pro sont validés par un administrateur).
delete from public.clinic_settings where key = 'staff_code';
