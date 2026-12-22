-- Apply before enabling PREP_AGENT_URL. The Express service is the only writer.
create table if not exists public.prep_sheets (
  user_id uuid not null references auth.users(id) on delete cascade,
  analysis_id uuid not null,
  created_at timestamptz not null default now(),
  sheet jsonb not null check (
    jsonb_typeof(sheet) = 'object'
    and sheet ? 'analysisId' and sheet->>'analysisId' = analysis_id::text
    and not (sheet ?| array['resumeText','jobDescription','saveTicket'])
  ),
  primary key (user_id, analysis_id)
);
create index if not exists prep_sheets_recent
  on public.prep_sheets (user_id, created_at desc, analysis_id desc);
alter table public.prep_sheets enable row level security;
revoke all on public.prep_sheets from anon, authenticated;
grant select, delete on public.prep_sheets to authenticated;
grant select, insert, delete on public.prep_sheets to service_role;
drop policy if exists prep_sheet_owner_read on public.prep_sheets;
create policy prep_sheet_owner_read on public.prep_sheets for select
  to authenticated using (auth.uid() = user_id);
drop policy if exists prep_sheet_owner_delete on public.prep_sheets;
create policy prep_sheet_owner_delete on public.prep_sheets for delete
  to authenticated using (auth.uid() = user_id);
