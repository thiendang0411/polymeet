-- PolyMeet · lưu trữ bền vững cho phần quản trị (Supabase)
-- Dán toàn bộ file này vào Supabase → SQL Editor → Run.
-- Dữ liệu nằm trong schema riêng "polymeet" (không expose qua PostgREST).
-- Chỉ truy cập được qua các hàm công khai pm_* (SECURITY DEFINER) có kiểm tra
-- một mã bí mật của máy chủ (sha256). Publishable key để lộ cũng không đọc được dữ liệu.

create schema if not exists polymeet;

create table if not exists polymeet.cfg (
  id int primary key default 1,
  secret_hash text,
  claimed_at timestamptz,
  constraint cfg_single check (id = 1)
);

create table if not exists polymeet.kv (
  k text primary key,
  v jsonb,
  updated_at timestamptz default now()
);

create table if not exists polymeet.archives (
  id text primary key,
  room_id text,
  title text,
  started_at timestamptz,
  ended_at timestamptz,
  meta jsonb,
  data jsonb,
  search text
);
create index if not exists archives_started_idx on polymeet.archives (started_at desc);

-- Kiểm tra mã bí mật máy chủ. Trả về true nếu khớp với bản đã "claim".
create or replace function polymeet._ok(p_secret text)
returns boolean language sql stable security definer set search_path = polymeet as $$
  select exists (select 1 from polymeet.cfg where id = 1 and secret_hash = encode(digest(p_secret, 'sha256'), 'hex'));
$$;

-- Lần đầu: lưu sha256 của mã bí mật nếu chưa có ai claim. Sau đó chỉ xác thực.
create or replace function public.pm_claim(p_secret text)
returns boolean language plpgsql security definer set search_path = polymeet as $$
declare h text;
begin
  if length(coalesce(p_secret,'')) < 32 then raise exception 'secret too short'; end if;
  h := encode(digest(p_secret, 'sha256'), 'hex');
  insert into polymeet.cfg (id, secret_hash, claimed_at) values (1, h, now())
    on conflict (id) do nothing;
  return exists (select 1 from polymeet.cfg where id = 1 and secret_hash = h);
end; $$;

create or replace function public.pm_kv_all(p_secret text)
returns table (k text, v jsonb) language plpgsql security definer set search_path = polymeet as $$
begin
  if not polymeet._ok(p_secret) then raise exception 'unauthorized'; end if;
  return query select kv.k, kv.v from polymeet.kv;
end; $$;

-- p_v = null -> xoá khoá
create or replace function public.pm_kv_set(p_secret text, p_k text, p_v jsonb)
returns void language plpgsql security definer set search_path = polymeet as $$
begin
  if not polymeet._ok(p_secret) then raise exception 'unauthorized'; end if;
  if p_v is null then delete from polymeet.kv where k = p_k;
  else insert into polymeet.kv (k, v, updated_at) values (p_k, p_v, now())
       on conflict (k) do update set v = excluded.v, updated_at = now();
  end if;
end; $$;

-- startedAt / endedAt trong meta tính bằng mili-giây
create or replace function public.pm_arch_put(p_secret text, p_id text, p_meta jsonb, p_data jsonb, p_search text)
returns void language plpgsql security definer set search_path = polymeet as $$
begin
  if not polymeet._ok(p_secret) then raise exception 'unauthorized'; end if;
  insert into polymeet.archives (id, room_id, title, started_at, ended_at, meta, data, search)
  values (
    p_id,
    p_meta->>'roomId',
    p_meta->>'title',
    to_timestamp((p_meta->>'startedAt')::bigint / 1000.0),
    case when p_meta ? 'endedAt' and p_meta->>'endedAt' is not null then to_timestamp((p_meta->>'endedAt')::bigint / 1000.0) end,
    p_meta, p_data, lower(coalesce(p_search, ''))
  )
  on conflict (id) do update set
    room_id = excluded.room_id, title = excluded.title,
    started_at = excluded.started_at, ended_at = excluded.ended_at,
    meta = excluded.meta, data = excluded.data, search = excluded.search;
end; $$;

-- Có p_q -> kèm cả data để máy chủ rút trích đoạn khớp; không có -> chỉ meta.
create or replace function public.pm_arch_list(p_secret text, p_q text default '', p_from timestamptz default null, p_to timestamptz default null, p_limit int default 200)
returns table (id text, meta jsonb, data jsonb) language plpgsql security definer set search_path = polymeet as $$
begin
  if not polymeet._ok(p_secret) then raise exception 'unauthorized'; end if;
  return query
    select a.id, a.meta, case when coalesce(p_q,'') <> '' then a.data else null end
    from polymeet.archives a
    where (p_from is null or a.started_at >= p_from)
      and (p_to is null or a.started_at < p_to)
      and (coalesce(p_q,'') = '' or a.search like '%' || lower(p_q) || '%')
    order by a.started_at desc
    limit greatest(1, least(coalesce(p_limit, 500), 1000));
end; $$;

create or replace function public.pm_arch_get(p_secret text, p_id text)
returns jsonb language plpgsql security definer set search_path = polymeet as $$
declare d jsonb;
begin
  if not polymeet._ok(p_secret) then raise exception 'unauthorized'; end if;
  select data into d from polymeet.archives where id = p_id;
  return d;
end; $$;

create or replace function public.pm_arch_del(p_secret text, p_ids text[])
returns int language plpgsql security definer set search_path = polymeet as $$
declare n int;
begin
  if not polymeet._ok(p_secret) then raise exception 'unauthorized'; end if;
  delete from polymeet.archives where id = any(p_ids);
  get diagnostics n = row_count;
  return n;
end; $$;

-- Cho phép gọi bằng publishable/anon key (mọi hàm đều tự kiểm tra mã bí mật bên trong)
grant execute on function
  public.pm_claim(text), public.pm_kv_all(text), public.pm_kv_set(text, text, jsonb),
  public.pm_arch_put(text, text, jsonb, jsonb, text),
  public.pm_arch_list(text, text, timestamptz, timestamptz, int),
  public.pm_arch_get(text, text), public.pm_arch_del(text, text[])
  to anon, authenticated;
