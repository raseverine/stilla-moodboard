-- Notes internes : le lien client ne reçoit jamais le champ "annotation" des photos.
create or replace function public.shared_board(token text)
returns json language sql stable security definer set search_path = public as $$
  select json_build_object(
    'id', b.id, 'name', b.name,
    'items', (select coalesce(jsonb_agg(i - 'annotation'), '[]'::jsonb) from jsonb_array_elements(b.items) i),
    'share_mode', b.share_mode,
    'approved_at', b.approved_at, 'updated_at', b.updated_at,
    'comments', coalesce((select json_agg(json_build_object(
        'id', c.id, 'author', c.author, 'from_owner', c.from_owner, 'body', c.body, 'created_at', c.created_at)
        order by c.created_at) from public.comments c where c.board_id = b.id), '[]'::json))
  from public.boards b where b.share_token = token and token is not null;
$$;
