-- Таблица записей FlexyFit и правила доступа (уже применено в проекте Supabase)
create table public.records (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  kind text not null check (kind in ('exercises','templates','workouts','plans')),
  id text not null check (char_length(id) <= 100),
  data jsonb not null check (pg_column_size(data) <= 200000),
  updated_at timestamptz not null,
  primary key (user_id, kind, id)
);
alter table public.records enable row level security;
create policy "own records: read" on public.records for select to authenticated using ((select auth.uid()) = user_id);
create policy "own records: add" on public.records for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "own records: change" on public.records for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
revoke all on public.records from anon, authenticated;
grant select, insert, update on public.records to authenticated;

-- более старая версия не затирает более новую
create function public.keep_newer() returns trigger language plpgsql set search_path = '' as $$
begin
  if new.updated_at < old.updated_at then return null; end if;
  return new;
end $$;
create trigger keep_newer before update on public.records for each row execute function public.keep_newer();
