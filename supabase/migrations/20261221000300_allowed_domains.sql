-- INNOCEAN Europe staff may sign in. Further domains and single
-- addresses (e.g. extern.innocean.eu people, CPL) are added by an admin.
insert into public.allowed_email_domains (domain) values ('innocean.eu')
on conflict do nothing;
