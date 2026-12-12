-- Phase 5-6 : rôles, statuts de compte, cloisonnement des données, administration.

-- 1. Rôles et statuts --------------------------------------------------------
alter table profiles drop constraint if exists profiles_role_check;
alter table profiles add constraint profiles_role_check check (role in ('patient','doctor','staff','admin'));
alter table profiles add column if not exists status text not null default 'active';
alter table profiles add constraint profiles_status_check check (status in ('active','pending','suspended'));
alter table profiles add column if not exists phone text check (phone is null or char_length(phone) <= 30);
alter table profiles add column if not exists birth_date date;
alter table profiles add column if not exists city text check (city is null or char_length(city) <= 80);
alter table profiles add column if not exists address text check (address is null or char_length(address) <= 200);
alter table profiles add column if not exists updated_at timestamptz not null default now();
alter table profiles add constraint profiles_name_len check (char_length(full_name) between 2 and 80);

-- Personnel déjà existant : on le passe en attente de validation (le code clinique était public).
update profiles set status = 'pending' where role in ('doctor','staff');

create or replace function public.my_role() returns text language sql stable security definer set search_path = public as $$
  select role from profiles where id = auth.uid() and status = 'active';
$$;
-- Personnel de la clinique actif (médecin, accueil, admin).
create or replace function public.is_staff() returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles where id = auth.uid() and status = 'active' and role in ('doctor','staff','admin'));
$$;
-- Accueil ou admin : voient toute la clinique. Un médecin ne voit que ses patients.
create or replace function public.is_clinic() returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles where id = auth.uid() and status = 'active' and role in ('staff','admin'));
$$;
create or replace function public.is_admin() returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles where id = auth.uid() and status = 'active' and role = 'admin');
$$;
create or replace function public.my_doctor_id() returns uuid language sql stable security definer set search_path = public as $$
  select d.id from doctors d join profiles p on p.id = d.user_id where d.user_id = auth.uid() and p.status = 'active';
$$;

-- 2. Journal d'administration et signalements ---------------------------------
create table if not exists admin_audit (
  id bigint generated always as identity primary key,
  actor_id uuid references auth.users on delete set null,
  action text not null,
  target text,
  details jsonb,
  created_at timestamptz not null default now()
);
alter table admin_audit enable row level security;
create policy "audit: admin lit" on admin_audit for select to authenticated using (is_admin());

create or replace function public.audit(p_action text, p_target text, p_details jsonb default null) returns void
language sql security definer set search_path = public as $$
  insert into admin_audit (actor_id, action, target, details) values (auth.uid(), p_action, p_target, p_details);
$$;

create table if not exists reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid not null references auth.users on delete cascade default auth.uid(),
  target_type text not null check (target_type in ('doctor','message','user','other')),
  target_id uuid,
  reason text not null check (char_length(reason) between 5 and 1000),
  status text not null default 'open' check (status in ('open','resolved','dismissed')),
  resolution text,
  resolved_by uuid references auth.users on delete set null,
  resolved_at timestamptz,
  created_at timestamptz not null default now()
);
alter table reports enable row level security;
create policy "signalements: créer" on reports for insert to authenticated with check (reporter_id = auth.uid() and status = 'open');
create policy "signalements: lire" on reports for select to authenticated using (reporter_id = auth.uid() or is_admin());

-- 3. Spécialités ----------------------------------------------------------------
create table if not exists specialties (
  id uuid primary key default gen_random_uuid(),
  name text not null unique check (char_length(name) between 2 and 60),
  created_at timestamptz not null default now()
);
alter table specialties enable row level security;
create policy "spécialités: lecture publique" on specialties for select using (true);
create policy "spécialités: admin" on specialties for all to authenticated using (is_admin()) with check (is_admin());
insert into specialties (name) select distinct specialty from doctors on conflict do nothing;
insert into specialties (name) values ('Médecin généraliste'),('Pédiatre'),('Cardiologue'),('Dermatologue'),('Gynécologue'),('Ophtalmologue'),('Psychiatre'),('Kinésithérapeute'),('Dentiste') on conflict do nothing;

-- 4. Profil professionnel des médecins -----------------------------------------
alter table doctors add column if not exists bio text check (bio is null or char_length(bio) <= 1500);
alter table doctors add column if not exists diplomas text[] not null default '{}';
alter table doctors add column if not exists experience text check (experience is null or char_length(experience) <= 1500);
alter table doctors add column if not exists languages text[] not null default '{Français}';
alter table doctors add column if not exists address text check (address is null or char_length(address) <= 200);
alter table doctors add column if not exists postal_code text check (postal_code is null or char_length(postal_code) <= 10);
alter table doctors add column if not exists city text check (city is null or char_length(city) <= 80);
alter table doctors add column if not exists lat double precision check (lat is null or lat between -90 and 90);
alter table doctors add column if not exists lng double precision check (lng is null or lng between -180 and 180);
alter table doctors add column if not exists price_cabinet integer check (price_cabinet is null or price_cabinet between 0 and 1000);
alter table doctors add column if not exists price_visio integer check (price_visio is null or price_visio between 0 and 1000);
alter table doctors add column if not exists sector text check (sector is null or sector in ('Secteur 1','Secteur 2','Non conventionné'));
alter table doctors add column if not exists accepts_vitale boolean not null default true;
alter table doctors add column if not exists photo_url text check (photo_url is null or photo_url ~ '^https://');
alter table doctors add column if not exists auto_confirm boolean not null default true;
alter table doctors add column if not exists published boolean not null default true;
alter table doctors add column if not exists updated_at timestamptz not null default now();

-- Données de démonstration des fiches existantes (signalées comme fictives dans l'interface).
update doctors set city = coalesce(city,'Lyon'), postal_code = coalesce(postal_code,'69003'), address = coalesce(address,'12 rue des Tilleuls'),
  lat = coalesce(lat,45.7600), lng = coalesce(lng,4.8500), sector = coalesce(sector,'Secteur 1'),
  price_cabinet = coalesce(price_cabinet, case when specialty in ('Cardiologue') then 60 when specialty = 'Gynécologue' then 50 else 30 end),
  price_visio = case when visio then coalesce(price_visio, 30) else price_visio end;

-- Un médecin ne peut pas changer son compte lié ni sa publication ; seul l'admin le peut.
create or replace function public.doctors_guard() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if not is_admin() then new.user_id := old.user_id; new.published := old.published; end if;
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists doctors_guard on doctors;
create trigger doctors_guard before update on doctors for each row execute function doctors_guard();

drop policy if exists "médecins: lecture publique" on doctors;
drop policy if exists "médecins: modif staff ou soi" on doctors;
create policy "médecins: lecture" on doctors for select using (published or is_clinic() or user_id = auth.uid());
create policy "médecins: modifier sa fiche ou accueil" on doctors for update to authenticated
  using (user_id = auth.uid() and my_doctor_id() = id or is_clinic()) with check (user_id = auth.uid() and my_doctor_id() = id or is_clinic());
create policy "médecins: admin crée" on doctors for insert to authenticated with check (is_admin());

-- 5. Absences et congés ---------------------------------------------------------
create table if not exists doctor_absences (
  id uuid primary key default gen_random_uuid(),
  doctor_id uuid not null references doctors on delete cascade,
  starts_on date not null,
  ends_on date not null,
  reason text check (reason is null or char_length(reason) <= 120),
  created_at timestamptz not null default now(),
  check (ends_on >= starts_on)
);
alter table doctor_absences enable row level security;
create policy "absences: médecin ou accueil" on doctor_absences for all to authenticated
  using (doctor_id = my_doctor_id() or is_clinic()) with check (doctor_id = my_doctor_id() or is_clinic());
create index if not exists doctor_absences_doc on doctor_absences (doctor_id, starts_on, ends_on);

drop policy if exists "horaires: gestion" on doctor_hours;
create policy "horaires: gestion" on doctor_hours for all to authenticated
  using (doctor_id = my_doctor_id() or is_clinic()) with check (doctor_id = my_doctor_id() or is_clinic());

-- 6. Favoris ----------------------------------------------------------------------
create table if not exists favorites (
  patient_id uuid not null references auth.users on delete cascade default auth.uid(),
  doctor_id uuid not null references doctors on delete cascade,
  created_at timestamptz not null default now(),
  primary key (patient_id, doctor_id)
);
alter table favorites enable row level security;
create policy "favoris: les siens" on favorites for all to authenticated using (patient_id = auth.uid()) with check (patient_id = auth.uid());

-- 7. Rendez-vous : statuts et traçabilité -------------------------------------------
alter table appointments drop constraint if exists appointments_status_check;
alter table appointments add constraint appointments_status_check check (status in ('pending','confirmed','cancelled','done','no_show'));
alter table appointments add column if not exists cancelled_by uuid references auth.users on delete set null;
alter table appointments add column if not exists cancel_reason text check (cancel_reason is null or char_length(cancel_reason) <= 200);
alter table appointments add column if not exists first_visit boolean not null default false;
alter table appointments add column if not exists patient_note text check (patient_note is null or char_length(patient_note) <= 500);
alter table appointments add column if not exists updated_at timestamptz not null default now();
create index if not exists appointments_doctor_idx on appointments (doctor_id, starts_at);

drop policy if exists "rdv: patient ou staff" on appointments;
drop policy if exists "rdv: staff modifie" on appointments;
create policy "rdv: lire (patient, son médecin, accueil)" on appointments for select to authenticated
  using (patient_id = auth.uid() or doctor_id = my_doctor_id() or is_clinic());
-- Aucune écriture directe : tout passe par les fonctions serveur ci-dessous.

-- 8. Profils : qui voit quoi ---------------------------------------------------------
drop policy if exists "profil: lire le sien ou staff" on profiles;
drop policy if exists "profil: modifier le sien" on profiles;
create policy "profil: lire" on profiles for select to authenticated using (
  id = auth.uid() or is_clinic()
  or (my_doctor_id() is not null and (
       exists (select 1 from appointments a where a.patient_id = profiles.id and a.doctor_id = my_doctor_id())
    or exists (select 1 from messages m where m.patient_id = profiles.id and m.doctor_id = my_doctor_id())
    or exists (select 1 from visio_requests v where v.patient_id = profiles.id and (v.doctor_id = my_doctor_id() or v.status = 'waiting')))));
create policy "profil: modifier le sien" on profiles for update to authenticated using (id = auth.uid())
  with check (id = auth.uid() and role = (select p.role from profiles p where p.id = auth.uid()) and status = (select p.status from profiles p where p.id = auth.uid()));
create or replace function public.profiles_touch() returns trigger language plpgsql as $$ begin new.updated_at := now(); return new; end $$;
drop trigger if exists profiles_touch on profiles;
create trigger profiles_touch before update on profiles for each row execute function profiles_touch();

-- 9. Visio à la demande : un médecin ne voit que la file et ses propres visios ---------
drop policy if exists "visio: patient ou staff lit" on visio_requests;
drop policy if exists "visio: staff modifie" on visio_requests;
drop policy if exists "visio: patient annule" on visio_requests;
create policy "visio: lire" on visio_requests for select to authenticated
  using (patient_id = auth.uid() or is_clinic() or doctor_id = my_doctor_id() or (status = 'waiting' and is_staff()));
create policy "visio: patient annule" on visio_requests for update to authenticated
  using (patient_id = auth.uid() and status in ('waiting','assigned')) with check (patient_id = auth.uid() and status = 'cancelled');
create policy "visio: médecin affecté" on visio_requests for update to authenticated
  using (doctor_id = my_doctor_id() or is_clinic()) with check (doctor_id = my_doctor_id() or is_clinic());

drop policy if exists "attente: staff lit" on waitlist;
create policy "attente: médecin ou accueil lit" on waitlist for select to authenticated using (doctor_id = my_doctor_id() or is_clinic());

-- 10. Notifications typées (prêtes pour e-mail / SMS) ------------------------------
alter table notifications add column if not exists kind text not null default 'info';
alter table notifications add column if not exists link text;
alter table notifications add column if not exists email_status text not null default 'not_sent' check (email_status in ('not_sent','queued','sent','failed'));
alter table notifications add column if not exists sms_status text not null default 'not_sent' check (sms_status in ('not_sent','queued','sent','failed'));
create index if not exists notifications_user_idx on notifications (user_id, created_at desc);

create or replace function public.notify(p_user uuid, p_kind text, p_body text, p_link text default null) returns void
language sql security definer set search_path = public as $$
  insert into notifications (user_id, kind, body, link) select p_user, p_kind, p_body, p_link where p_user is not null;
$$;

-- 11. Signalisation visio protégée (canaux privés Realtime) --------------------------
create or replace function public.can_join_topic(p_topic text) returns boolean language sql stable security definer set search_path = public as $$
  select case
    when p_topic = 'u:' || auth.uid()::text then true
    when p_topic = 'pro' then is_staff()
    when p_topic like 'room:%' then exists (
        select 1 from appointments a where 'room:' || a.id::text = p_topic and (a.patient_id = auth.uid() or a.doctor_id = my_doctor_id()))
      or exists (
        select 1 from visio_requests v where 'room:' || v.id::text = p_topic and (v.patient_id = auth.uid() or v.doctor_id = my_doctor_id() or (is_clinic())))
    else false end;
$$;
drop policy if exists "canaux: lire" on realtime.messages;
drop policy if exists "canaux: écrire" on realtime.messages;
create policy "canaux: lire" on realtime.messages for select to authenticated using (public.can_join_topic((select realtime.topic())));
create policy "canaux: écrire" on realtime.messages for insert to authenticated with check (public.can_join_topic((select realtime.topic())));
