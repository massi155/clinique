-- Phase 4-5 : réservation robuste, recherche, espace médecin, administration.

-- Normalisation pour la recherche (minuscules, sans accents).
create or replace function public.norm(t text) returns text language sql immutable as $$
  select translate(lower(coalesce(t,'')), 'àâäáãåçéèêëíìîïñóòôöõúùûüýÿœæ', 'aaaaaaceeeeiiiinooooouuuuyyoa');
$$;

-- Créneaux libres : horaires - absences - RDV existants (chevauchement), heure de Paris, 15 min de délai.
drop function if exists public.available_slots(date, integer);
create or replace function public.available_slots(p_from date, p_days integer default 5, p_doctor uuid default null)
returns table(doctor_id uuid, starts_at timestamptz, ends_at timestamptz)
language sql stable security definer set search_path = public as $$
  with days as (
    select (p_from + i)::date as d from generate_series(0, least(greatest(p_days,1),62) - 1) i
  ), slots as (
    select h.doctor_id, s as starts_at, s + make_interval(mins => doc.slot_minutes) as ends_at
    from days
    join doctor_hours h on h.weekday = extract(isodow from days.d)
    join doctors doc on doc.id = h.doctor_id and doc.published and (p_doctor is null or doc.id = p_doctor)
    cross join lateral generate_series(
      (days.d + h.start_time) at time zone 'Europe/Paris',
      (days.d + h.end_time) at time zone 'Europe/Paris' - make_interval(mins => doc.slot_minutes),
      make_interval(mins => doc.slot_minutes)) s
    where not exists (select 1 from doctor_absences ab where ab.doctor_id = h.doctor_id and days.d between ab.starts_on and ab.ends_on)
  )
  select s.doctor_id, s.starts_at, s.ends_at from slots s
  where s.starts_at > now() + interval '15 minutes'
    and not exists (select 1 from appointments a where a.doctor_id = s.doctor_id and a.status in ('pending','confirmed')
                    and a.starts_at < s.ends_at and a.ends_at > s.starts_at)
  order by s.starts_at;
$$;

-- Moteur de recherche : texte, spécialité, ville / code postal, visio, distance, disponibilité, pertinence.
create or replace function public.search_doctors(p_q text default null, p_specialty text default null, p_city text default null,
  p_visio boolean default null, p_lat double precision default null, p_lng double precision default null, p_within_days integer default null)
returns table(id uuid, name text, specialty text, visio boolean, room text, address text, postal_code text, city text,
  price_cabinet integer, price_visio integer, sector text, languages text[], photo_url text, bg text, fg text,
  next_slot timestamptz, slots_7d integer, distance_km double precision, score integer)
language sql stable security definer set search_path = public as $$
  with av as (
    select s.doctor_id, min(s.starts_at) as nxt, count(*) filter (where s.starts_at < now() + interval '7 days')::int as n7
    from available_slots((now() at time zone 'Europe/Paris')::date, 30) s group by s.doctor_id
  ), base as (
    select d.*, av.nxt, coalesce(av.n7,0) as n7,
      case when p_lat is null or d.lat is null then null else
        6371 * 2 * asin(sqrt(power(sin(radians(d.lat - p_lat)/2),2) + cos(radians(p_lat))*cos(radians(d.lat))*power(sin(radians(d.lng - p_lng)/2),2))) end as dist,
      norm(coalesce(nullif(trim(p_q),''),'')) as q
    from doctors d left join av on av.doctor_id = d.id
    where d.published
  )
  select b.id, b.name, b.specialty, b.visio, b.room, b.address, b.postal_code, b.city, b.price_cabinet, b.price_visio, b.sector,
    b.languages, b.photo_url, b.bg, b.fg, b.nxt, b.n7, round(b.dist::numeric, 1)::double precision,
    (case when b.q = '' then 0 else
       (case when norm(b.name) like '%' || b.q || '%' then 30 else 0 end) +
       (case when norm(b.specialty) like b.q || '%' then 25 when norm(b.specialty) like '%' || b.q || '%' then 15 else 0 end) +
       (case when norm(array_to_string(b.diplomas,' ') || ' ' || coalesce(b.bio,'')) like '%' || b.q || '%' then 5 else 0 end) end)
    + (case when b.nxt is not null then 3 else 0 end) as score
  from base b
  where (b.q = '' or norm(b.name || ' ' || b.specialty || ' ' || coalesce(b.city,'') || ' ' || coalesce(b.bio,'') || ' ' || array_to_string(b.diplomas,' ')) like '%' || b.q || '%')
    and (p_specialty is null or p_specialty = '' or b.specialty = p_specialty)
    and (p_city is null or trim(p_city) = '' or norm(b.city) like norm(trim(p_city)) || '%' or b.postal_code like trim(p_city) || '%')
    and (p_visio is null or b.visio = p_visio)
    and (p_within_days is null or (b.nxt is not null and b.nxt < now() + make_interval(days => p_within_days)))
  order by score desc, b.dist nulls last, b.nxt nulls last, b.name;
$$;

-- Réservation (patient actif) : verrou par médecin, vérification serveur du créneau, index unique en dernier rempart.
drop function if exists public.book_appointment(uuid, timestamptz, text, text);
create or replace function public.book_appointment(p_doctor uuid, p_start timestamptz, p_mode text, p_motif text,
  p_first_visit boolean default false, p_note text default null)
returns appointments language plpgsql security definer set search_path = public as $$
declare v_doc doctors; v_slot record; v_app appointments; v_name text; v_status text;
begin
  if my_role() is distinct from 'patient' then raise exception 'Connectez-vous avec un compte patient pour réserver'; end if;
  select * into v_doc from doctors where id = p_doctor and published;
  if not found then raise exception 'Médecin introuvable'; end if;
  if coalesce(p_mode,'cabinet') not in ('cabinet','visio') then raise exception 'Mode de consultation invalide'; end if;
  if p_mode = 'visio' and not v_doc.visio then raise exception 'Ce médecin ne consulte pas en visio'; end if;
  if char_length(coalesce(p_motif,'')) > 200 or char_length(coalesce(p_note,'')) > 500 then raise exception 'Texte trop long'; end if;
  perform pg_advisory_xact_lock(hashtext(p_doctor::text));
  select * into v_slot from available_slots((p_start at time zone 'Europe/Paris')::date, 1, p_doctor) s where s.starts_at = p_start;
  if not found then raise exception 'Ce créneau n''est plus disponible'; end if;
  if (select count(*) from appointments where patient_id = auth.uid() and doctor_id = p_doctor and status in ('pending','confirmed') and starts_at > now()) >= 3 then
    raise exception 'Vous avez déjà 3 rendez-vous à venir avec ce médecin';
  end if;
  v_status := case when v_doc.auto_confirm then 'confirmed' else 'pending' end;
  begin
    insert into appointments (doctor_id, patient_id, starts_at, ends_at, mode, motif, status, first_visit, patient_note)
    values (p_doctor, auth.uid(), v_slot.starts_at, v_slot.ends_at, coalesce(nullif(p_mode,''),'cabinet'),
            coalesce(nullif(trim(p_motif),''),'Consultation'), v_status, coalesce(p_first_visit,false), nullif(trim(p_note),''))
    returning * into v_app;
  exception when unique_violation then raise exception 'Ce créneau vient d''être réservé par quelqu''un d''autre';
  end;
  delete from waitlist where patient_id = auth.uid() and doctor_id = p_doctor;
  select full_name into v_name from profiles where id = auth.uid();
  perform log_agent('Planification', format('Nouveau RDV : %s avec %s le %s (%s).', v_name, v_doc.name, fmt_paris(v_app.starts_at), v_app.mode));
  perform notify(auth.uid(), case when v_status = 'confirmed' then 'appointment_confirmed' else 'appointment_pending' end,
    case when v_status = 'confirmed'
      then format('RDV confirmé avec %s le %s (%s). Un rappel vous sera envoyé la veille.', v_doc.name, fmt_paris(v_app.starts_at), case when v_app.mode = 'visio' then 'en visio' else 'au cabinet' end)
      else format('Demande de RDV envoyée à %s pour le %s. Vous serez prévenu(e) dès sa confirmation.', v_doc.name, fmt_paris(v_app.starts_at)) end,
    'patient.html#rdv');
  perform notify(v_doc.user_id, 'appointment_new', format('Nouveau RDV%s : %s le %s (%s)%s.', case when v_status = 'pending' then ' à confirmer' else '' end,
    v_name, fmt_paris(v_app.starts_at), v_app.mode, case when v_app.first_visit then ', nouveau patient' else '' end), 'pro.html#agenda');
  return v_app;
end $$;

-- Déplacer un RDV (patient, son médecin ou l'accueil), même médecin.
create or replace function public.reschedule_appointment(p_id uuid, p_start timestamptz, p_mode text default null)
returns appointments language plpgsql security definer set search_path = public as $$
declare v_app appointments; v_doc doctors; v_slot record; v_mode text; v_by_patient boolean; v_old timestamptz;
begin
  select * into v_app from appointments where id = p_id for update;
  if not found or not (v_app.patient_id = auth.uid() or v_app.doctor_id = my_doctor_id() or is_clinic()) then raise exception 'Rendez-vous introuvable'; end if;
  if v_app.status not in ('pending','confirmed') or v_app.starts_at < now() then raise exception 'Ce rendez-vous ne peut plus être modifié'; end if;
  select * into v_doc from doctors where id = v_app.doctor_id;
  v_mode := coalesce(nullif(p_mode,''), v_app.mode);
  if v_mode not in ('cabinet','visio') then raise exception 'Mode de consultation invalide'; end if;
  if v_mode = 'visio' and not v_doc.visio then raise exception 'Ce médecin ne consulte pas en visio'; end if;
  v_by_patient := v_app.patient_id = auth.uid(); v_old := v_app.starts_at;
  perform pg_advisory_xact_lock(hashtext(v_app.doctor_id::text));
  if p_start <> v_app.starts_at then
    select * into v_slot from available_slots((p_start at time zone 'Europe/Paris')::date, 1, v_app.doctor_id) s where s.starts_at = p_start;
    if not found then raise exception 'Ce créneau n''est plus disponible'; end if;
    begin
      update appointments set starts_at = v_slot.starts_at, ends_at = v_slot.ends_at, mode = v_mode, reminder_sent = false, updated_at = now(),
        status = case when v_by_patient and not v_doc.auto_confirm then 'pending' else status end
      where id = p_id returning * into v_app;
    exception when unique_violation then raise exception 'Ce créneau vient d''être réservé par quelqu''un d''autre';
    end;
  else
    update appointments set mode = v_mode, updated_at = now() where id = p_id returning * into v_app;
  end if;
  perform log_agent('Planification', format('RDV déplacé : %s, %s → %s (%s).', v_doc.name, fmt_paris(v_old), fmt_paris(v_app.starts_at), v_app.mode));
  if v_by_patient then
    perform notify(v_doc.user_id, 'appointment_moved', format('Un patient a déplacé son RDV du %s au %s (%s).', fmt_paris(v_old), fmt_paris(v_app.starts_at), v_app.mode), 'pro.html#agenda');
    perform notify(auth.uid(), 'appointment_moved', format('Votre RDV avec %s est déplacé au %s.', v_doc.name, fmt_paris(v_app.starts_at)), 'patient.html#rdv');
  else
    perform notify(v_app.patient_id, 'appointment_moved', format('%s a déplacé votre RDV du %s au %s (%s).', v_doc.name, fmt_paris(v_old), fmt_paris(v_app.starts_at), v_app.mode), 'patient.html#rdv');
  end if;
  return v_app;
end $$;

-- Annuler (patient, son médecin, accueil) avec motif ; propose le créneau à la liste d'attente.
drop function if exists public.cancel_appointment(uuid);
create or replace function public.cancel_appointment(p_id uuid, p_reason text default null)
returns void language plpgsql security definer set search_path = public as $$
declare v_app appointments; v_doc doctors; w record; v_by_patient boolean;
begin
  select * into v_app from appointments where id = p_id for update;
  if not found or not (v_app.patient_id = auth.uid() or v_app.doctor_id = my_doctor_id() or is_clinic()) then raise exception 'Rendez-vous introuvable'; end if;
  if v_app.status not in ('pending','confirmed') then return; end if;
  if v_app.starts_at < now() then raise exception 'Ce rendez-vous est passé : il ne peut plus être annulé'; end if;
  v_by_patient := v_app.patient_id = auth.uid();
  update appointments set status = 'cancelled', cancelled_by = auth.uid(), cancel_reason = left(nullif(trim(p_reason),''),200), updated_at = now() where id = p_id;
  select * into v_doc from doctors where id = v_app.doctor_id;
  perform log_agent('Planification', format('Annulation du RDV de %s le %s.', v_doc.name, fmt_paris(v_app.starts_at)));
  if v_by_patient then
    perform notify(v_doc.user_id, 'appointment_cancelled', format('RDV annulé par le patient : %s%s.', fmt_paris(v_app.starts_at), coalesce(' (' || nullif(trim(p_reason),'') || ')','')), 'pro.html#agenda');
  else
    perform notify(v_app.patient_id, 'appointment_cancelled', format('Votre RDV avec %s le %s a été annulé par la clinique%s.', v_doc.name, fmt_paris(v_app.starts_at), coalesce(' : ' || nullif(trim(p_reason),''),'')), 'patient.html#rdv');
  end if;
  if agent_on('Planification') then
    for w in select wl.patient_id, p.full_name from waitlist wl join profiles p on p.id = wl.patient_id
      where wl.doctor_id = v_app.doctor_id and wl.patient_id <> v_app.patient_id order by wl.created_at limit 3
    loop
      perform notify(w.patient_id, 'slot_freed', format('Un créneau s''est libéré avec %s le %s. Réservez-le vite.', v_doc.name, fmt_paris(v_app.starts_at)), 'medecin.html?id=' || v_doc.id);
      perform log_agent('Planification', format('Créneau libéré proposé à %s (liste d''attente de %s).', w.full_name, v_doc.name));
    end loop;
  end if;
end $$;

-- Confirmer un RDV en attente (médecin concerné ou accueil).
create or replace function public.confirm_appointment(p_id uuid) returns void language plpgsql security definer set search_path = public as $$
declare v_app appointments; v_doc doctors;
begin
  select * into v_app from appointments where id = p_id for update;
  if not found or not (v_app.doctor_id = my_doctor_id() or is_clinic()) then raise exception 'Rendez-vous introuvable'; end if;
  if v_app.status <> 'pending' then raise exception 'Ce rendez-vous n''est pas en attente'; end if;
  update appointments set status = 'confirmed', updated_at = now() where id = p_id;
  select * into v_doc from doctors where id = v_app.doctor_id;
  perform notify(v_app.patient_id, 'appointment_confirmed', format('%s a confirmé votre RDV du %s.', v_doc.name, fmt_paris(v_app.starts_at)), 'patient.html#rdv');
end $$;

-- Clore un RDV : honoré ou patient absent.
create or replace function public.set_appointment_outcome(p_id uuid, p_status text) returns void language plpgsql security definer set search_path = public as $$
declare v_app appointments;
begin
  if p_status not in ('done','no_show') then raise exception 'Statut invalide'; end if;
  select * into v_app from appointments where id = p_id for update;
  if not found or not (v_app.doctor_id = my_doctor_id() or is_clinic()) then raise exception 'Rendez-vous introuvable'; end if;
  if v_app.status not in ('confirmed','done','no_show') then raise exception 'Ce rendez-vous ne peut pas être clos'; end if;
  if v_app.starts_at > now() + interval '30 minutes' then raise exception 'Le rendez-vous n''a pas encore commencé'; end if;
  update appointments set status = p_status, updated_at = now() where id = p_id;
end $$;

-- Agenda pro : médecin = ses RDV ; accueil / admin = toute la clinique (ou un médecin).
create or replace function public.pro_appointments(p_from timestamptz, p_to timestamptz, p_doctor uuid default null)
returns table(id uuid, doctor_id uuid, patient_id uuid, patient_name text, patient_phone text, starts_at timestamptz, ends_at timestamptz,
  mode text, motif text, status text, first_visit boolean, patient_note text, cancel_reason text, created_at timestamptz)
language sql stable security definer set search_path = public as $$
  select a.id, a.doctor_id, a.patient_id, p.full_name, p.phone, a.starts_at, a.ends_at, a.mode, a.motif, a.status, a.first_visit, a.patient_note, a.cancel_reason, a.created_at
  from appointments a join profiles p on p.id = a.patient_id
  where a.starts_at >= p_from and a.starts_at < p_to and (p_to - p_from) <= interval '62 days'
    and (a.doctor_id = my_doctor_id() or is_clinic())
    and (p_doctor is null or a.doctor_id = p_doctor)
  order by a.starts_at;
$$;
-- Ancien nom conservé (visio, compatibilité), désormais cloisonné.
create or replace function public.staff_appointments(p_from timestamptz, p_to timestamptz)
returns table(id uuid, doctor_id uuid, patient_name text, starts_at timestamptz, ends_at timestamptz, mode text, motif text, status text, created_at timestamptz)
language sql stable security definer set search_path = public as $$
  select a.id, a.doctor_id, a.patient_name, a.starts_at, a.ends_at, a.mode, a.motif, a.status, a.created_at
  from pro_appointments(p_from, p_to) a where a.status in ('pending','confirmed','done','no_show');
$$;

-- Patients d'un médecin (ou de la clinique pour l'accueil).
create or replace function public.pro_patients(p_search text default null)
returns table(patient_id uuid, full_name text, phone text, birth_date date, city text, last_visit timestamptz, next_visit timestamptz, visits integer, no_shows integer)
language sql stable security definer set search_path = public as $$
  select p.id, p.full_name, p.phone, p.birth_date, p.city,
    max(a.starts_at) filter (where a.starts_at < now() and a.status in ('done','confirmed')),
    min(a.starts_at) filter (where a.starts_at >= now() and a.status in ('pending','confirmed')),
    count(*) filter (where a.status = 'done')::int, count(*) filter (where a.status = 'no_show')::int
  from appointments a join profiles p on p.id = a.patient_id
  where (a.doctor_id = my_doctor_id() or is_clinic()) and is_staff()
    and (p_search is null or norm(p.full_name) like '%' || norm(p_search) || '%')
  group by p.id order by p.full_name;
$$;

-- Statistiques d'activité (médecin : les siennes ; accueil/admin : un médecin ou toute la clinique).
create or replace function public.pro_stats(p_doctor uuid default null, p_days integer default 30) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_doc uuid; r jsonb; v_free int; v_booked int;
begin
  if not is_staff() then raise exception 'Accès réservé'; end if;
  v_doc := case when is_clinic() then p_doctor else my_doctor_id() end;
  if not is_clinic() and v_doc is null then raise exception 'Fiche médecin introuvable'; end if;
  select count(*) into v_free from available_slots((now() at time zone 'Europe/Paris')::date, 7, v_doc);
  select count(*) into v_booked from appointments where (v_doc is null or doctor_id = v_doc) and status in ('pending','confirmed') and starts_at between now() and now() + interval '7 days';
  select jsonb_build_object(
    'past_total', count(*) filter (where starts_at < now() and starts_at > now() - make_interval(days => p_days)),
    'done', count(*) filter (where status = 'done' and starts_at > now() - make_interval(days => p_days)),
    'no_show', count(*) filter (where status = 'no_show' and starts_at > now() - make_interval(days => p_days)),
    'cancelled', count(*) filter (where status = 'cancelled' and starts_at > now() - make_interval(days => p_days)),
    'upcoming', count(*) filter (where status in ('pending','confirmed') and starts_at >= now()),
    'pending', count(*) filter (where status = 'pending' and starts_at >= now()),
    'visio_share', round(100.0 * count(*) filter (where mode = 'visio' and status <> 'cancelled') / nullif(count(*) filter (where status <> 'cancelled'),0)),
    'new_patients', count(*) filter (where first_visit and status <> 'cancelled' and starts_at > now() - make_interval(days => p_days)),
    'fill_7d', round(100.0 * v_booked / nullif(v_booked + v_free, 0)),
    'per_day', (select coalesce(jsonb_agg(jsonb_build_object('day', d, 'n', n) order by d), '[]') from (
        select (a2.starts_at at time zone 'Europe/Paris')::date d, count(*) n from appointments a2
        where (v_doc is null or a2.doctor_id = v_doc) and a2.status <> 'cancelled' and a2.starts_at > now() - make_interval(days => p_days) and a2.starts_at < now() + interval '14 days'
        group by 1) x))
  into r from appointments where v_doc is null or doctor_id = v_doc;
  return r;
end $$;

-- File de visio : un médecin voit les demandes en attente et les siennes ; l'accueil voit tout.
create or replace function public.staff_queue()
returns table(id uuid, patient_name text, reason text, status text, priority text, high boolean, triage_note text, suggested_doctor uuid, doctor_id uuid, created_at timestamptz)
language sql stable security definer set search_path = public as $$
  select v.id, p.full_name, v.reason, v.status, v.priority, v.high, v.triage_note, v.suggested_doctor, v.doctor_id, v.created_at
  from visio_requests v join profiles p on p.id = v.patient_id
  where is_staff() and v.status in ('waiting','assigned','incall') and (v.status = 'waiting' or v.doctor_id = my_doctor_id() or is_clinic())
  order by v.high desc, v.created_at;
$$;

create or replace function public.assign_visio(p_req uuid, p_doctor uuid) returns void language plpgsql security definer set search_path = public as $$
declare v_doc doctors; v_req visio_requests; v_name text;
begin
  if not is_staff() then raise exception 'Réservé à la clinique'; end if;
  select * into v_req from visio_requests where id = p_req for update;
  if not found or v_req.status <> 'waiting' then raise exception 'Demande déjà prise en charge'; end if;
  select * into v_doc from doctors where id = coalesce(p_doctor, v_req.suggested_doctor);
  if not found then raise exception 'Choisissez un médecin'; end if;
  if not is_clinic() and v_doc.id is distinct from my_doctor_id() then raise exception 'Un médecin ne peut prendre que pour lui-même'; end if;
  update visio_requests set status = 'assigned', doctor_id = v_doc.id, assigned_at = now() where id = p_req;
  select full_name into v_name from profiles where id = v_req.patient_id;
  perform notify(v_req.patient_id, 'visio_assigned', format('%s va vous rejoindre en visio.', v_doc.name), 'visio.html?req=' || p_req);
  perform notify(v_doc.user_id, 'visio_assigned', format('Visio à la demande : %s vous attend.', v_name), 'visio.html?req=' || p_req);
  perform log_agent('Visio', format('%s affecté(e) à %s (validé par %s).', v_name, v_doc.name, (select full_name from profiles where id = auth.uid())));
end $$;

-- ---------------------------- Administration ----------------------------
create or replace function public.admin_overview() returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'Accès réservé aux administrateurs'; end if;
  return jsonb_build_object(
    'users', (select jsonb_object_agg(role, n) from (select role, count(*) n from profiles group by role) x),
    'pending', (select count(*) from profiles where status = 'pending'),
    'suspended', (select count(*) from profiles where status = 'suspended'),
    'doctors', (select count(*) from doctors), 'doctors_published', (select count(*) from doctors where published),
    'appts_today', (select count(*) from appointments where status <> 'cancelled' and (starts_at at time zone 'Europe/Paris')::date = (now() at time zone 'Europe/Paris')::date),
    'appts_7d', (select count(*) from appointments where status <> 'cancelled' and starts_at between now() and now() + interval '7 days'),
    'appts_30d_past', (select count(*) from appointments where status <> 'cancelled' and starts_at between now() - interval '30 days' and now()),
    'cancel_rate_30d', (select round(100.0 * count(*) filter (where status = 'cancelled') / nullif(count(*),0)) from appointments where created_at > now() - interval '30 days'),
    'reports_open', (select count(*) from reports where status = 'open'),
    'signups_7d', (select count(*) from profiles where created_at > now() - interval '7 days'));
end $$;

create or replace function public.admin_users(p_search text default null, p_role text default null, p_status text default null)
returns table(id uuid, email text, full_name text, role text, status text, phone text, created_at timestamptz, last_sign_in_at timestamptz, doctor_id uuid, doctor_name text)
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'Accès réservé aux administrateurs'; end if;
  return query select p.id, u.email::text, p.full_name, p.role, p.status, p.phone, p.created_at, u.last_sign_in_at, d.id, d.name
    from profiles p join auth.users u on u.id = p.id left join doctors d on d.user_id = p.id
    where (p_role is null or p_role = '' or p.role = p_role) and (p_status is null or p_status = '' or p.status = p_status)
      and (p_search is null or p_search = '' or norm(p.full_name || ' ' || u.email) like '%' || norm(p_search) || '%')
    order by (p.status = 'pending') desc, p.created_at desc limit 300;
end $$;

create or replace function public.admin_set_user(p_id uuid, p_role text, p_status text) returns void language plpgsql security definer set search_path = public as $$
declare v_old profiles;
begin
  if not is_admin() then raise exception 'Accès réservé aux administrateurs'; end if;
  if p_role not in ('patient','doctor','staff','admin') or p_status not in ('active','pending','suspended') then raise exception 'Valeur invalide'; end if;
  select * into v_old from profiles where id = p_id for update;
  if not found then raise exception 'Utilisateur introuvable'; end if;
  if p_id = auth.uid() and (p_role <> 'admin' or p_status <> 'active') then raise exception 'Vous ne pouvez pas retirer vos propres droits d''administrateur'; end if;
  update profiles set role = p_role, status = p_status where id = p_id;
  perform audit('user.update', p_id::text, jsonb_build_object('name', v_old.full_name, 'role', jsonb_build_array(v_old.role, p_role), 'status', jsonb_build_array(v_old.status, p_status)));
  if v_old.status = 'pending' and p_status = 'active' then perform notify(p_id, 'account_validated', 'Votre compte professionnel a été validé. Bienvenue !', 'pro.html'); end if;
  if p_status = 'suspended' and v_old.status <> 'suspended' then perform notify(p_id, 'account_suspended', 'Votre compte a été suspendu par un administrateur.', null); end if;
end $$;

create or replace function public.admin_set_doctor(p_id uuid, p_published boolean, p_unlink boolean default false) returns void language plpgsql security definer set search_path = public as $$
declare v_old doctors;
begin
  if not is_admin() then raise exception 'Accès réservé aux administrateurs'; end if;
  select * into v_old from doctors where id = p_id for update;
  if not found then raise exception 'Médecin introuvable'; end if;
  update doctors set published = p_published, user_id = case when p_unlink then null else user_id end where id = p_id;
  perform audit('doctor.update', p_id::text, jsonb_build_object('name', v_old.name, 'published', p_published, 'unlinked', p_unlink));
end $$;

create or replace function public.admin_reports() returns table(id uuid, reporter text, target_type text, target_id uuid, target_label text, reason text, status text, resolution text, created_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'Accès réservé aux administrateurs'; end if;
  return query select r.id, p.full_name, r.target_type, r.target_id,
    coalesce((select d.name from doctors d where d.id = r.target_id), (select x.full_name from profiles x where x.id = r.target_id)),
    r.reason, r.status, r.resolution, r.created_at
    from reports r left join profiles p on p.id = r.reporter_id order by (r.status = 'open') desc, r.created_at desc limit 300;
end $$;

create or replace function public.admin_resolve_report(p_id uuid, p_status text, p_resolution text default null) returns void language plpgsql security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'Accès réservé aux administrateurs'; end if;
  if p_status not in ('resolved','dismissed','open') then raise exception 'Statut invalide'; end if;
  update reports set status = p_status, resolution = left(p_resolution, 500), resolved_by = auth.uid(), resolved_at = now() where id = p_id;
  if not found then raise exception 'Signalement introuvable'; end if;
  perform audit('report.' || p_status, p_id::text, jsonb_build_object('resolution', p_resolution));
end $$;

create or replace function public.audit_specialties() returns trigger language plpgsql security definer set search_path = public as $$
begin
  perform audit('specialty.' || lower(tg_op), coalesce(new.name, old.name), null);
  return coalesce(new, old);
end $$;
drop trigger if exists audit_specialties on specialties;
create trigger audit_specialties after insert or update or delete on specialties for each row execute function audit_specialties();

-- ---------------------------- Droits d'exécution ----------------------------
-- Fonctions internes : jamais appelables depuis l'API.
revoke execute on function public.notify(uuid, text, text, text) from public, anon, authenticated;
revoke execute on function public.audit(text, text, jsonb) from public, anon, authenticated;
revoke execute on function public.log_agent(text, text) from public, anon, authenticated;
revoke execute on function public.agents_cron() from public, anon, authenticated;
revoke execute on function public.triage_visio() from public, anon, authenticated;
revoke execute on function public.doctors_guard() from public, anon, authenticated;
revoke execute on function public.audit_specialties() from public, anon, authenticated;
-- Actions qui demandent un compte : pas pour les visiteurs anonymes.
revoke execute on function public.book_appointment(uuid, timestamptz, text, text, boolean, text) from public, anon;
revoke execute on function public.reschedule_appointment(uuid, timestamptz, text) from public, anon;
revoke execute on function public.cancel_appointment(uuid, text) from public, anon;
revoke execute on function public.confirm_appointment(uuid) from public, anon;
revoke execute on function public.set_appointment_outcome(uuid, text) from public, anon;
revoke execute on function public.pro_appointments(timestamptz, timestamptz, uuid) from public, anon;
revoke execute on function public.staff_appointments(timestamptz, timestamptz) from public, anon;
revoke execute on function public.pro_patients(text) from public, anon;
revoke execute on function public.pro_stats(uuid, integer) from public, anon;
revoke execute on function public.staff_queue() from public, anon;
revoke execute on function public.assign_visio(uuid, uuid) from public, anon;
revoke execute on function public.admin_overview() from public, anon;
revoke execute on function public.admin_users(text, text, text) from public, anon;
revoke execute on function public.admin_set_user(uuid, text, text) from public, anon;
revoke execute on function public.admin_set_doctor(uuid, boolean, boolean) from public, anon;
revoke execute on function public.admin_reports() from public, anon;
revoke execute on function public.admin_resolve_report(uuid, text, text) from public, anon;
grant execute on function public.book_appointment(uuid, timestamptz, text, text, boolean, text), public.reschedule_appointment(uuid, timestamptz, text),
  public.cancel_appointment(uuid, text), public.confirm_appointment(uuid), public.set_appointment_outcome(uuid, text),
  public.pro_appointments(timestamptz, timestamptz, uuid), public.staff_appointments(timestamptz, timestamptz), public.pro_patients(text),
  public.pro_stats(uuid, integer), public.staff_queue(), public.assign_visio(uuid, uuid), public.admin_overview(), public.admin_users(text, text, text),
  public.admin_set_user(uuid, text, text), public.admin_set_doctor(uuid, boolean, boolean), public.admin_reports(), public.admin_resolve_report(uuid, text, text)
  to authenticated;
grant execute on function public.available_slots(date, integer, uuid), public.search_doctors(text, text, text, boolean, double precision, double precision, integer), public.norm(text) to anon, authenticated;

-- Visio : début / fin de séance par les participants (remplace les écritures directes).
create or replace function public.visio_state(p_id uuid, p_state text) returns void language plpgsql security definer set search_path = public as $$
declare v_req visio_requests; v_app appointments;
begin
  if p_state not in ('incall','done') then raise exception 'État invalide'; end if;
  select * into v_req from visio_requests where id = p_id for update;
  if found then
    if not (v_req.patient_id = auth.uid() or v_req.doctor_id = my_doctor_id() or is_clinic()) then raise exception 'Visio introuvable'; end if;
    if v_req.status in ('done','cancelled') then return; end if;
    if p_state = 'incall' and v_req.status = 'waiting' then return; end if;
    update visio_requests set status = p_state where id = p_id;
    return;
  end if;
  select * into v_app from appointments where id = p_id for update;
  if not found or not (v_app.patient_id = auth.uid() or v_app.doctor_id = my_doctor_id() or is_clinic()) then raise exception 'Visio introuvable'; end if;
  if p_state = 'done' and v_app.patient_id <> auth.uid() and v_app.status = 'confirmed' then
    update appointments set status = 'done', updated_at = now() where id = p_id;
  end if;
end $$;
revoke execute on function public.visio_state(uuid, text) from public, anon;
grant execute on function public.visio_state(uuid, text) to authenticated;

-- Rappels : notifications typées.
create or replace function public.agents_cron() returns void language plpgsql security definer set search_path = public as $$
declare a record; v record; n int := 0;
begin
  if agent_on('Rappels') then
    for a in select ap.*, d.name as dname, d.room from appointments ap join doctors d on d.id = ap.doctor_id
      where ap.status = 'confirmed' and not ap.reminder_sent and ap.starts_at between now() and now() + interval '24 hours'
    loop
      perform notify(a.patient_id, 'reminder', format('Rappel : RDV avec %s le %s (%s).', a.dname, fmt_paris(a.starts_at),
        case when a.mode = 'visio' then 'en visio, lien dans « Mes rendez-vous »' else 'au cabinet, ' || coalesce(a.room,'clinique') end), 'patient.html#rdv');
      update appointments set reminder_sent = true where id = a.id; n := n + 1;
    end loop;
    if n > 0 then perform log_agent('Rappels', format('%s rappel(s) envoyé(s) pour les RDV des prochaines 24 h.', n)); end if;
  end if;
  if agent_on('Visio') then
    for v in select vr.id, vr.patient_id, vr.suggested_doctor, d.name as dname, d.user_id as duser, p.full_name from visio_requests vr
      join doctors d on d.id = vr.suggested_doctor join profiles p on p.id = vr.patient_id
      where vr.status = 'waiting' and vr.created_at < now() - interval '3 minutes'
        and not exists (select 1 from visio_requests x where x.doctor_id = vr.suggested_doctor and x.status in ('assigned','incall'))
    loop
      update visio_requests set status = 'assigned', doctor_id = v.suggested_doctor, assigned_at = now() where id = v.id;
      perform notify(v.patient_id, 'visio_assigned', format('%s va vous rejoindre en visio.', v.dname), 'visio.html?req=' || v.id);
      perform notify(v.duser, 'visio_assigned', format('Visio à la demande : %s vous attend.', v.full_name), 'visio.html?req=' || v.id);
      perform log_agent('Visio', format('Affectation automatique : %s → %s (aucune validation en 3 min).', v.full_name, v.dname));
    end loop;
  end if;
  update visio_requests set status = 'done' where status in ('waiting','assigned','incall') and created_at < now() - interval '3 hours';
end $$;
revoke execute on function public.agents_cron() from public, anon, authenticated;
