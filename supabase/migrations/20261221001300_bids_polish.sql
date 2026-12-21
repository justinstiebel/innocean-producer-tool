-- Bids: an executive producer per bid, and agency costs that can be edited
-- in place instead of removed and added again.

alter table public.bids
  add column executive_producer text check (executive_producer is null or length(executive_producer) between 1 and 120);

grant insert (executive_producer) on public.bids to authenticated;
grant update (executive_producer) on public.bids to authenticated;

create policy agency_costs_update on public.agency_costs
  for update to authenticated
  using (public.can_edit_job(job_id))
  with check (public.can_edit_job(job_id));

grant update (label, amount_net) on public.agency_costs to authenticated;

drop trigger agency_costs_audit on public.agency_costs;
create trigger agency_costs_audit after insert or update or delete on public.agency_costs
  for each row execute function public.write_audit();
