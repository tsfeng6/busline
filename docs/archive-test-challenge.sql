-- One-time close. A second execution must fail rather than overwrite final scores.
begin;
set local lock_timeout = '4s';
lock table public.game_contest_entries in share row exclusive mode;
create table public.game_challenge_archive (
  challenge_id text not null, game text not null, scope text not null,
  user_id uuid not null references auth.users(id) on delete cascade,
  score numeric not null, achieved_at timestamptz not null, final_rank bigint not null,
  archived_at timestamptz not null default now(),
  primary key(challenge_id, game, scope, user_id)
);
alter table public.game_challenge_archive enable row level security;
revoke all on public.game_challenge_archive from public, anon, authenticated, service_role;
insert into public.game_challenge_archive(challenge_id,game,scope,user_id,score,achieved_at,final_rank)
select 'busline-test', game, scope, user_id, score, achieved_at,
  row_number() over(partition by game,scope order by score desc, achieved_at, user_id)
from public.game_contest_entries e
where ((game in ('line','station','accessibility') and scope in ('北京市','上海市'))
  or (game,scope) in (('city','全国'),('county','河北省')))
  and not exists (select 1 from public.game_contest_suspensions s where s.user_id=e.user_id);

-- Keep the original client contract and resolve profile changes at read time.
create or replace function public.get_game_contest_board(p_game text, p_scope text)
returns table(rank bigint, display_name text, avatar_path text, avatar_url text, score numeric,
  achieved_at timestamptz, is_current_user boolean)
language sql stable security definer set search_path = '' as $$
  select r.final_rank, coalesce(p.display_name, '巴士玩家'), p.avatar_path, p.avatar_url, r.score,
    r.achieved_at, coalesce(r.user_id = auth.uid(), false)
  from public.game_challenge_archive r left join public.game_profiles p on p.id = r.user_id
  where r.challenge_id='busline-test' and r.game=p_game and r.scope=p_scope
    and (r.final_rank <= 5 or r.user_id = auth.uid())
    and not exists (select 1 from public.game_contest_suspensions s where s.user_id=r.user_id)
  order by r.final_rank;
$$;
select game,scope,count(*) as archived,max(final_rank) as last_rank
from public.game_challenge_archive group by game,scope;
commit;
