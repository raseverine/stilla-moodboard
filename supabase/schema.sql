-- Stilla mood boards: tables, security rules and share-link functions.
-- Run once in the Supabase SQL editor (or with `supabase db push`).

create table if not exists public.boards (
  id text primary key,
  owner uuid not null references auth.users (id) on delete cascade default auth.uid(),
  name text not null default 'Sans titre',
  items jsonb not null default '[]'::jsonb,
  share_token text unique,
  share_mode text not null default 'comment' check (share_mode in ('read', 'comment')),
  approved_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.comments (
  id bigint generated always as identity primary key,
  board_id text not null references public.boards (id) on delete cascade,
  author text not null,
  from_owner boolean not null default false,
  body text not null check (char_length(body) between 1 and 2000),
  created_at timestamptz not null default now()
);
create index if not exists comments_board_idx on public.comments (board_id, created_at);

-- Explicit API access (projects may be created without automatic grants).
-- Row level security below still limits each user to their own rows.
grant usage on schema public to anon, authenticated;
grant select, insert, update, delete on public.boards, public.comments to authenticated;
grant usage, select on all sequences in schema public to authenticated;

alter table public.boards enable row level security;
alter table public.comments enable row level security;

-- The photographer sees and edits only their own boards.
drop policy if exists boards_owner on public.boards;
create policy boards_owner on public.boards
  for all using (owner = auth.uid()) with check (owner = auth.uid());

-- The photographer reads and writes comments on their own boards.
drop policy if exists comments_owner on public.comments;
create policy comments_owner on public.comments
  for all using (exists (select 1 from public.boards b where b.id = board_id and b.owner = auth.uid()))
  with check (exists (select 1 from public.boards b where b.id = board_id and b.owner = auth.uid()));

-- Clients have no account: they reach one board only through its share token,
-- via these functions, which run with the table owner's rights.
create or replace function public.shared_board(token text)
returns json language sql stable security definer set search_path = public as $$
  select json_build_object(
    'id', b.id, 'name', b.name,
    -- Internal photo notes ("annotation") are for the studio only: never sent to clients.
    'items', (select coalesce(jsonb_agg(i - 'annotation'), '[]'::jsonb) from jsonb_array_elements(b.items) i),
    'share_mode', b.share_mode,
    'approved_at', b.approved_at, 'updated_at', b.updated_at,
    'comments', coalesce((select json_agg(json_build_object(
        'id', c.id, 'author', c.author, 'from_owner', c.from_owner, 'body', c.body, 'created_at', c.created_at)
        order by c.created_at) from public.comments c where c.board_id = b.id), '[]'::json))
  from public.boards b where b.share_token = token and token is not null;
$$;

create or replace function public.shared_comment(token text, author text, body text)
returns void language plpgsql security definer set search_path = public as $$
declare bid text;
begin
  select id into bid from public.boards where share_token = token and share_mode = 'comment';
  if bid is null then raise exception 'Lien invalide ou commentaires fermés'; end if;
  insert into public.comments (board_id, author, body)
  values (bid, left(coalesce(nullif(trim(author), ''), 'Client'), 80), trim(body));
end $$;

create or replace function public.shared_approve(token text, approved boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  update public.boards set approved_at = case when approved then now() else null end
  where share_token = token and share_mode = 'comment';
  if not found then raise exception 'Lien invalide'; end if;
end $$;

revoke all on function public.shared_board(text) from public;
revoke all on function public.shared_comment(text, text, text) from public;
revoke all on function public.shared_approve(text, boolean) from public;
grant execute on function public.shared_board(text) to anon, authenticated;
grant execute on function public.shared_comment(text, text, text) to anon, authenticated;
grant execute on function public.shared_approve(text, boolean) to anon, authenticated;

-- Photos: a public-read bucket. File names are random, so a photo can only be
-- opened by someone who already has its address (i.e. from a shared board).
insert into storage.buckets (id, name, public) values ('photos', 'photos', true)
on conflict (id) do nothing;

drop policy if exists photos_owner_write on storage.objects;
create policy photos_owner_write on storage.objects for insert to authenticated
  with check (bucket_id = 'photos' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists photos_owner_delete on storage.objects;
create policy photos_owner_delete on storage.objects for delete to authenticated
  using (bucket_id = 'photos' and (storage.foldername(name))[1] = auth.uid()::text);
-- Storage needs read access on an object to delete it.
drop policy if exists photos_owner_read on storage.objects;
create policy photos_owner_read on storage.objects for select to authenticated
  using (bucket_id = 'photos' and (storage.foldername(name))[1] = auth.uid()::text);
