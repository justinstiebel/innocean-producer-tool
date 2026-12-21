-- The job number issued by Account is the job's key: required, unique,
-- stored upper-case, in Account's format (e.g. KSKBPE26-501, HMEAVA26-0305).

alter table public.jobs drop constraint if exists jobs_job_number_check;

update public.jobs set job_number = upper(regexp_replace(job_number, '\s+', '', 'g'))
where job_number is not null;

alter table public.jobs
  alter column job_number set not null,
  add constraint jobs_job_number_format
    check (job_number ~ '^[A-Z]{2,10}[0-9]{2}-[0-9]{3,5}$');
