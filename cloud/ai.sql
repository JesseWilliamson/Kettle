-- Run as the migration owner. Grant the app role only USAGE and EXECUTE (AI.md).
begin;
create schema if not exists kettle_ai;
revoke all on schema kettle_ai from public;

-- Prices and reservations are stored as integer millionths of a US dollar.
-- No email, prompt, chat content, vault ID or provider secret is needed.
create table if not exists kettle_ai.calls (
  id uuid primary key default gen_random_uuid(),
  account text not null check (account ~ '^[a-f0-9]{64}$'),
  started_at timestamptz not null,
  micros integer not null check (micros >= 0),
  settled boolean not null default false
);
create index if not exists calls_started on kettle_ai.calls (started_at);

-- A zero hold reads the account's usage without spending a request.
create or replace function kettle_ai.admit(actor text, hold integer)
returns jsonb language plpgsql volatile security definer
set search_path = pg_catalog set timezone = 'UTC' as $$
declare
  per_minute constant integer := 10;
  per_day constant integer := 40;
  per_month constant integer := 500000;
  project_daily constant integer := 1000000;
  project_monthly constant integer := 5000000;
  stamp timestamptz;
  today timestamptz;
  month_start timestamptz;
  stats record;
  ticket uuid;
  reason text;
  retry timestamptz;
begin
  if actor is null or actor !~ '^[a-f0-9]{64}$' or hold is null or hold < 0 then
    raise exception 'Invalid account or amount';
  end if;
  if hold > 0 then
    -- All accounts share one project budget. Lock only for the admission
    -- transaction. The next statement sees the previous writer's commit.
    if current_setting('transaction_isolation') <> 'read committed' then
      raise exception 'Admission requires read committed';
    end if;
    perform pg_advisory_xact_lock(1262838868, 1);
  end if;
  stamp := clock_timestamp();
  today := date_trunc('day', stamp);
  month_start := date_trunc('month', stamp);
  select count(*) filter (where account = actor and started_at > stamp - interval '60 seconds') as recent,
         min(started_at) filter (where account = actor and started_at > stamp - interval '60 seconds') as oldest,
         count(*) filter (where account = actor and started_at >= today) as daily,
         coalesce(sum(micros) filter (where account = actor and started_at >= month_start), 0) as monthly,
         count(*) filter (where started_at >= today) as project_calls,
         coalesce(sum(micros) filter (where started_at >= today), 0) as project_day,
         coalesce(sum(micros) filter (where started_at >= month_start), 0) as project_month
    into stats from kettle_ai.calls
    where started_at >= least(month_start, stamp - interval '60 seconds');

  if hold > 0 then
    if stats.monthly + hold > per_month then
      reason := 'account_month'; retry := month_start + interval '1 month';
    elsif stats.project_month + hold > project_monthly then
      reason := 'project_month'; retry := month_start + interval '1 month';
    elsif stats.daily >= per_day then
      reason := 'account_day'; retry := today + interval '1 day';
    elsif stats.project_day + hold > project_daily or stats.project_calls >= 500 then
      reason := 'project_day'; retry := today + interval '1 day';
    elsif stats.recent >= per_minute then
      reason := 'account_minute'; retry := stats.oldest + interval '60 seconds';
    else
      insert into kettle_ai.calls(account, started_at, micros)
        values (actor, stamp, hold) returning id into ticket;
      stats.daily := stats.daily + 1;
      stats.monthly := stats.monthly + hold;
      delete from kettle_ai.calls where started_at < stamp - interval '35 days';
    end if;
  end if;
  return jsonb_build_object(
    'ticket', ticket, 'error', reason, 'retryAfter', ceil(extract(epoch from retry - stamp)),
    'usage', jsonb_build_object(
      'perMinute', per_minute, 'perDay', per_day, 'usedToday', stats.daily,
      'monthMicros', per_month, 'usedMicros', stats.monthly,
      'dayReset', today + interval '1 day', 'monthReset', month_start + interval '1 month'
    )
  );
end;
$$;

create or replace function kettle_ai.settle(actor text, ticket uuid, actual integer)
returns boolean language sql security definer set search_path = pg_catalog as $$
  update kettle_ai.calls set micros = actual, settled = true
    where id = ticket and account = actor and not settled and actual >= 0
    returning true;
$$;
revoke all on function kettle_ai.admit(text, integer) from public;
revoke all on function kettle_ai.settle(text, uuid, integer) from public;
commit;
