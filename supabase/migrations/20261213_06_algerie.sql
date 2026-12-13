-- Adaptation au public algérien : heure d'Alger, tarifs en dinars (DA), conventionnement CNAS/CASNOS,
-- médecins de démonstration fictifs à Alger. Les migrations précédentes ont été rejouées avec 'Africa/Algiers' à la place de 'Europe/Paris'.

alter table doctors drop constraint doctors_price_cabinet_check, drop constraint doctors_price_visio_check, drop constraint doctors_sector_check;
update doctors set sector='Conventionné CNAS';
alter table doctors add constraint doctors_price_cabinet_check check (price_cabinet is null or price_cabinet between 0 and 100000),
 add constraint doctors_price_visio_check check (price_visio is null or price_visio between 0 and 100000),
 add constraint doctors_sector_check check (sector is null or sector in ('Conventionné CNAS','Conventionné CASNOS','Non conventionné'));
alter table doctors alter column languages set default array['Arabe','Français'];

update doctors set city='Alger', postal_code='16035', address='Cité des Oliviers, Hydra', lat=36.7450, lng=3.0330, sector='Conventionné CNAS', accepts_vitale=true,
 languages = case when name in ('Dr Karim Haddad','Dr Lynda Mansouri') then array['Arabe','Français','Tamazight'] else array['Arabe','Français'] end,
 price_cabinet = case specialty when 'Cardiologue' then 4000 when 'Gynécologue' then 3500 when 'Dermatologue' then 3000 when 'Pédiatre' then 2500 else 2000 end,
 price_visio = case specialty when 'Cardiologue' then 3500 when 'Gynécologue' then 3000 when 'Dermatologue' then 2500 when 'Pédiatre' then 2000 else 1500 end;
update doctors set bio='Médecin généraliste, suivi des familles, maladies chroniques (diabète, hypertension) et certificats médicaux.', diplomas=array['Doctorat en médecine — Faculté de médecine d''Alger'], experience='12 ans d''exercice, dont 6 au CHU Mustapha Pacha.' where name='Dr Amina Benali';
update doctors set bio='Cardiologue : bilan cardiaque, ECG, échocardiographie, suivi de l''hypertension.', diplomas=array['Doctorat en médecine — Université d''Oran','DEMS de cardiologie'], experience='15 ans, ancien assistant au CHU d''Oran.' where name='Dr Yacine Boudiaf';
update doctors set bio='Dermatologue : acné, eczéma, dépistage des grains de beauté, dermatologie de l''enfant.', diplomas=array['Doctorat en médecine — Université de Tizi Ouzou','DEMS de dermatologie'], experience='9 ans d''exercice en cabinet et à l''hôpital.' where name='Dr Lynda Mansouri';
update doctors set bio='Pédiatre : suivi du nourrisson, vaccinations, urgences pédiatriques courantes.', diplomas=array['Doctorat en médecine — Faculté de médecine d''Alger','DEMS de pédiatrie'], experience='11 ans, dont 5 en service de pédiatrie au CHU Beni Messous.' where name='Dr Karim Haddad';
update doctors set bio='Gynécologue-obstétricienne : suivi de grossesse, contraception, échographie.', diplomas=array['Doctorat en médecine — Université de Constantine','DEMS de gynécologie-obstétrique'], experience='13 ans d''exercice.' where name='Dr Nadia Cherif';
select name, city, price_cabinet, sector from doctors order by name;
