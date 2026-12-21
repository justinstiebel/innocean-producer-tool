-- Signed-in users never need TRUNCATE, REFERENCES or TRIGGER on app tables.
-- TRUNCATE in particular skips row-level security, so take it away everywhere.
revoke truncate, references, trigger on all tables in schema public from anon, authenticated;

alter default privileges in schema public
  revoke truncate, references, trigger on tables from anon, authenticated;
