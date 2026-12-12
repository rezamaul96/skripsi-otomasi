-- ============================================================================
-- SkripsiFormat UPI 2024 — Supabase Database Schema & Row Level Security (RLS)
-- Jalankan script ini sekali di Supabase Dashboard -> SQL Editor -> Run
-- ============================================================================

-- 1. Tabel Draft Skripsi per Akun User
create table if not exists public.thesis_projects (
  user_id uuid not null references auth.users(id) on delete cascade,
  id text not null,
  title text not null default '',
  mode text not null default 'skripsi',
  data jsonb not null,
  updated_at timestamptz not null default now(),
  primary key (user_id, id)
);

create index if not exists idx_thesis_projects_user_updated
  on public.thesis_projects (user_id, updated_at desc);

-- 2. Tabel Snapshot Versi Revisi per Akun User
create table if not exists public.thesis_snapshots (
  user_id uuid not null references auth.users(id) on delete cascade,
  id text not null,
  project_id text not null,
  label text not null default '',
  data jsonb not null,
  created_at timestamptz not null default now(),
  primary key (user_id, id)
);

create index if not exists idx_thesis_snapshots_user_project
  on public.thesis_snapshots (user_id, project_id, created_at desc);

-- 3. Aktifkan Row Level Security (RLS) — Setiap user HANYA bisa akses datanya sendiri!
alter table public.thesis_projects enable row level security;
alter table public.thesis_snapshots enable row level security;

-- Policies untuk thesis_projects
drop policy if exists "Users can view own projects" on public.thesis_projects;
create policy "Users can view own projects"
  on public.thesis_projects for select
  using (auth.uid() = user_id);

drop policy if exists "Users can insert own projects" on public.thesis_projects;
create policy "Users can insert own projects"
  on public.thesis_projects for insert
  with check (auth.uid() = user_id);

drop policy if exists "Users can update own projects" on public.thesis_projects;
create policy "Users can update own projects"
  on public.thesis_projects for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "Users can delete own projects" on public.thesis_projects;
create policy "Users can delete own projects"
  on public.thesis_projects for delete
  using (auth.uid() = user_id);

-- Policies untuk thesis_snapshots
drop policy if exists "Users can view own snapshots" on public.thesis_snapshots;
create policy "Users can view own snapshots"
  on public.thesis_snapshots for select
  using (auth.uid() = user_id);

drop policy if exists "Users can insert own snapshots" on public.thesis_snapshots;
create policy "Users can insert own snapshots"
  on public.thesis_snapshots for insert
  with check (auth.uid() = user_id);

drop policy if exists "Users can delete own snapshots" on public.thesis_snapshots;
create policy "Users can delete own snapshots"
  on public.thesis_snapshots for delete
  using (auth.uid() = user_id);
