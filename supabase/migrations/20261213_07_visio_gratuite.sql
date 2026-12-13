-- Les téléconsultations sont gratuites : prix visio forcé à 0 par la base.
alter table public.doctors drop constraint if exists doctors_price_visio_check;
update public.doctors set price_visio = 0 where price_visio is distinct from 0;
alter table public.doctors alter column price_visio set default 0;
alter table public.doctors add constraint doctors_price_visio_check check (price_visio is null or price_visio = 0);
