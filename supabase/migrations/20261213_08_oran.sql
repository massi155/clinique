-- La clinique est située à Oran (données de démonstration : adresse exacte à préciser).
update public.doctors set address = 'Centre-ville', city = 'Oran', postal_code = '31000', lat = 35.6971, lng = -0.6308;
update public.doctors set experience = '11 ans, dont 5 en service de pédiatrie à l''EHU d''Oran.' where name = 'Dr Karim Haddad';
update public.doctors set experience = '12 ans d''exercice, dont 6 au CHU d''Oran.' where name = 'Dr Amina Benali';
update public.profiles set city = 'Oran' where city = 'Alger';
