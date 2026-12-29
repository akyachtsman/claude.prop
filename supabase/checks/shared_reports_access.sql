-- shared_reports_access.sql — who can reach a report link and a deal, asked of the real
-- access rules as three people: the owner, another signed-in person, a visitor.
--
-- It leaves nothing behind: it works on a made-up deal of its own, never reads a real
-- one's contents, and ALWAYS ends in an error, which undoes all of it. The error's text is the result:
--   "ACCESS CHECK PASSED: 16 of 16 ..."  or  "ACCESS CHECK FAILED: <which one>".
-- Run it whole, after any change to a policy, a grant or read_shared_report(). It deletes nothing, so switching a
-- link off and deleting its deal are not in it: those were proven on a scratch database (.main/SECURITY.md).
do $check$
declare
  owner_id uuid := (select user_id from public.properties limit 1);
  other_id uuid := gen_random_uuid();
  deal     text := 'access-check-' || gen_random_uuid();
  link     uuid;
  n        integer;
  passed   integer := 0;
  body     jsonb := '{"title": "Access check"}';
  got      jsonb;
  tab      text;
  try      text;
begin
  if owner_id is null then raise exception 'ACCESS CHECK FAILED: no account has a deal to check with'; end if;

  -- The owner: makes a deal and a link to it, and sees that link.
  perform set_config('request.jwt.claims', json_build_object('sub', owner_id, 'role', 'authenticated')::text, true);
  set local role authenticated;
  insert into public.properties (id, name, data) values (deal, 'Access check', '{}');
  insert into public.shared_reports (deal_id, report) values (deal, body) returning token into link;
  select count(*) into n from public.shared_reports s where s.token = link and s.user_id = owner_id
    and s.expires_at between now() + interval '29 days' and now() + interval '31 days';
  if n <> 1 then raise exception 'ACCESS CHECK FAILED: the owner does not see their link, or it does not last 30 days'; end if;
  passed := passed + 1;

  -- The browser cannot choose the token, the owner or how long a link lasts, or change one.
  foreach try in array array[
    format('insert into public.shared_reports (deal_id, report, token) values (%L, %L, gen_random_uuid())', deal, body),
    format('insert into public.shared_reports (deal_id, report, expires_at) values (%L, %L, now() + interval ''9 years'')', deal, body),
    format('insert into public.shared_reports (deal_id, report, user_id) values (%L, %L, %L)', deal, body, other_id),
    format('update public.shared_reports set expires_at = now() + interval ''9 years'' where token = %L', link)
  ] loop
    begin
      execute try;
      raise exception 'ACCESS CHECK FAILED: this was allowed: %', left(try, 80);
    exception when insufficient_privilege then passed := passed + 1;
    end;
  end loop;

  -- Someone else, signed in: none of it is there for them.
  perform set_config('request.jwt.claims', json_build_object('sub', other_id, 'role', 'authenticated')::text, true);
  foreach tab in array array['properties', 'prospects', 'shared_reports'] loop
    execute format('select count(*) from public.%I', tab) into n;
    if n <> 0 then raise exception 'ACCESS CHECK FAILED: another account sees % rows of %', n, tab; end if;
    passed := passed + 1;
  end loop;
  update public.properties set name = 'taken' where id = deal;
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'ACCESS CHECK FAILED: another account changed the deal'; end if;
  passed := passed + 1;
  begin
    insert into public.shared_reports (deal_id, report) values (deal, body);
    raise exception 'ACCESS CHECK FAILED: another account made a link to the deal';
  exception when foreign_key_violation then passed := passed + 1;
  end;

  -- A visitor: no table at all, and only the exact link.
  perform set_config('request.jwt.claims', '{"role": "anon"}', true);
  set local role anon;
  foreach tab in array array['properties', 'prospects', 'shared_reports'] loop
    begin
      execute format('select count(*) from public.%I', tab) into n;
      raise exception 'ACCESS CHECK FAILED: a visitor can read %', tab;
    exception when insufficient_privilege then passed := passed + 1;
    end;
  end loop;
  got := public.read_shared_report(link);
  if got -> 'report' is distinct from body or (select count(*) from jsonb_object_keys(got)) <> 2 then
    raise exception 'ACCESS CHECK FAILED: the link does not open the report, or gives more than it';
  end if;
  passed := passed + 1;
  if public.read_shared_report(gen_random_uuid()) is not null then raise exception 'ACCESS CHECK FAILED: a wrong link opens something'; end if;
  passed := passed + 1;

  -- Past its 30 days it opens nothing.
  reset role;
  update public.shared_reports set expires_at = now() - interval '1 second' where token = link;
  set local role anon;
  if public.read_shared_report(link) is not null then raise exception 'ACCESS CHECK FAILED: an ended link still opens'; end if;
  passed := passed + 1;
  raise exception 'ACCESS CHECK PASSED: % of 16. Everything it made is undone by this error.', passed;
end
$check$;
