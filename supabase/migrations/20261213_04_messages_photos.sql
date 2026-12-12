-- Notification au destinataire de chaque message.
create or replace function public.notify_message() returns trigger language plpgsql security definer set search_path = public as $$
declare v_doc doctors; v_name text;
begin
  select * into v_doc from doctors where id = new.doctor_id;
  if new.sender_id = new.patient_id then
    select full_name into v_name from profiles where id = new.patient_id;
    perform notify(v_doc.user_id, 'message', format('Nouveau message de %s : « %s »', v_name, left(new.body, 80)), 'pro.html#messages');
  else
    perform notify(new.patient_id, 'message', format('Nouveau message de %s : « %s »', v_doc.name, left(new.body, 80)), 'patient.html#messages');
  end if;
  return new;
end $$;
revoke execute on function public.notify_message() from public, anon, authenticated;
drop trigger if exists notify_message on public.messages;
create trigger notify_message after insert on public.messages for each row execute function public.notify_message();

-- Photos de profil des médecins : stockage public en lecture, écriture limitée au dossier du médecin.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('avatars', 'avatars', true, 2097152, array['image/jpeg','image/png','image/webp'])
on conflict (id) do update set public = true, file_size_limit = 2097152, allowed_mime_types = array['image/jpeg','image/png','image/webp'];
drop policy if exists "avatars: medecin ecrit" on storage.objects;
drop policy if exists "avatars: medecin modifie" on storage.objects;
drop policy if exists "avatars: medecin supprime" on storage.objects;
create policy "avatars: medecin ecrit" on storage.objects for insert to authenticated
  with check (bucket_id = 'avatars' and ((storage.foldername(name))[1] = public.my_doctor_id()::text or public.is_clinic()));
create policy "avatars: medecin modifie" on storage.objects for update to authenticated
  using (bucket_id = 'avatars' and ((storage.foldername(name))[1] = public.my_doctor_id()::text or public.is_clinic()));
create policy "avatars: medecin supprime" on storage.objects for delete to authenticated
  using (bucket_id = 'avatars' and ((storage.foldername(name))[1] = public.my_doctor_id()::text or public.is_clinic()));

-- Export RGPD : toutes les données du patient connecté.
create or replace function public.my_data_export() returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'profil', (select to_jsonb(p) from profiles p where p.id = auth.uid()),
    'rendez_vous', (select coalesce(jsonb_agg(to_jsonb(a) order by a.starts_at), '[]') from appointments a where a.patient_id = auth.uid()),
    'messages', (select coalesce(jsonb_agg(to_jsonb(m) order by m.created_at), '[]') from messages m where m.patient_id = auth.uid()),
    'visios', (select coalesce(jsonb_agg(to_jsonb(v) order by v.created_at), '[]') from visio_requests v where v.patient_id = auth.uid()),
    'favoris', (select coalesce(jsonb_agg(f.doctor_id), '[]') from favorites f where f.patient_id = auth.uid()),
    'notifications', (select coalesce(jsonb_agg(to_jsonb(n) order by n.created_at), '[]') from notifications n where n.user_id = auth.uid()),
    'exporte_le', now());
$$;
revoke execute on function public.my_data_export() from public, anon;
grant execute on function public.my_data_export() to authenticated;

-- Fils de discussion du patient (médecins avec qui il échange ou a eu RDV).
create or replace function public.patient_threads() returns table(doctor_id uuid, last_body text, last_at timestamptz)
language sql stable security definer set search_path = public as $$
  select d.id, m.body, coalesce(m.created_at, a.last_appt)
  from doctors d
  left join lateral (select body, created_at from messages where patient_id = auth.uid() and doctor_id = d.id order by created_at desc limit 1) m on true
  left join lateral (select max(created_at) last_appt from appointments where patient_id = auth.uid() and doctor_id = d.id) a on true
  where m.created_at is not null or a.last_appt is not null
  order by 3 desc nulls last;
$$;
revoke execute on function public.patient_threads() from public, anon;
grant execute on function public.patient_threads() to authenticated;
