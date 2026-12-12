-- Sweepercom site: posts, comments and image uploads.
-- Paste all of this into Supabase → SQL Editor → New query → Run. Safe to run again.

-- Who may post. Add your own user id here once (see the last lines of this file).
create table if not exists public.admins (
  user_id uuid primary key references auth.users on delete cascade
);
alter table public.admins enable row level security;
drop policy if exists "see yourself" on public.admins;
create policy "see yourself" on public.admins for select using (user_id = auth.uid());

create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.admins where user_id = auth.uid());
$$;

-- Posts: blog posts, forum topics, news. Only admins write; everyone reads what's published.
create table if not exists public.posts (
  id uuid primary key default gen_random_uuid(),
  slug text unique not null check (slug ~ '^[a-z0-9-]{1,80}$'),
  title text not null check (char_length(title) between 1 and 200),
  body text not null default '',
  cover text,
  tags text[] not null default '{}',
  kind text not null default 'blog' check (kind in ('blog', 'forum', 'news')),
  published boolean not null default false,
  pinned boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.posts enable row level security;
drop policy if exists "read published" on public.posts;
drop policy if exists "admins write" on public.posts;
create policy "read published" on public.posts for select using (published or public.is_admin());
create policy "admins write" on public.posts for all using (public.is_admin()) with check (public.is_admin());

create or replace function public.touch_post() returns trigger language plpgsql as $$
begin new.updated_at := now(); return new; end $$;
drop trigger if exists touch_post on public.posts;
create trigger touch_post before update on public.posts for each row execute function public.touch_post();

-- Comments on anything: thread = 'post:<slug>', 'bot:<slug>' or 'world:<id>'.
-- Visitors comment as anonymous users (Supabase "anonymous sign-ins" must be ON).
create table if not exists public.comments (
  id uuid primary key default gen_random_uuid(),
  thread text not null check (thread ~ '^(post|bot|world):[a-z0-9-]{1,80}$'),
  parent uuid references public.comments on delete cascade,
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 40),
  body text not null check (char_length(btrim(body)) between 1 and 2000),
  is_owner boolean not null default false,
  hidden boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists comments_thread on public.comments (thread, created_at);
alter table public.comments enable row level security;
drop policy if exists "read visible" on public.comments;
drop policy if exists "signed-in can post" on public.comments;
drop policy if exists "admins moderate" on public.comments;
drop policy if exists "delete own or admin" on public.comments;
create policy "read visible" on public.comments for select using (not hidden or public.is_admin());
create policy "signed-in can post" on public.comments for insert to authenticated with check (user_id = auth.uid());
create policy "admins moderate" on public.comments for update using (public.is_admin()) with check (public.is_admin());
create policy "delete own or admin" on public.comments for delete using (user_id = auth.uid() or public.is_admin());

-- Every new comment: 5 per 10 minutes per person, the owner badge set by the server (nobody can fake it),
-- and the name "Sweepercom" kept for the owner.
create or replace function public.comment_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if (select count(*) from public.comments where user_id = new.user_id and created_at > now() - interval '10 minutes') >= 5 then
    raise exception 'Slow down: 5 comments per 10 minutes.';
  end if;
  new.is_owner := public.is_admin();
  if not new.is_owner and lower(btrim(new.name)) like 'sweeper%' then
    new.name := new.name || ' (not the real one)';
  end if;
  new.hidden := false;
  new.created_at := now();
  return new;
end $$;
drop trigger if exists comment_guard on public.comments;
create trigger comment_guard before insert on public.comments for each row execute function public.comment_guard();

-- Image uploads for posts (public bucket "media"; only admins upload or delete).
insert into storage.buckets (id, name, public) values ('media', 'media', true) on conflict (id) do nothing;
drop policy if exists "media read" on storage.objects;
drop policy if exists "media admin upload" on storage.objects;
drop policy if exists "media admin delete" on storage.objects;
create policy "media read" on storage.objects for select using (bucket_id = 'media');
create policy "media admin upload" on storage.objects for insert to authenticated with check (bucket_id = 'media' and public.is_admin());
create policy "media admin delete" on storage.objects for delete using (bucket_id = 'media' and public.is_admin());

-- LAST STEP, once: make yourself the admin. Create your account in Authentication → Users → Add user
-- (email + password, auto-confirm), sign in with it on the site's admin page, copy the user id it shows
-- you, and run this line with it:
-- insert into public.admins (user_id) values ('PASTE-YOUR-USER-ID-HERE');
