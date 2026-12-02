alter table public.news_audit_logs
    add column actor_id uuid,
    add column actor_name text,
    add column record_type varchar(40) not null default 'NEWS_ARTICLE',
    add column record_id uuid,
    add column record_title text,
    add column previous_values jsonb,
    add column updated_values jsonb;

-- Preserve the identifiers independently of the original foreign keys.
update public.news_audit_logs
set actor_id = admin_id, record_id = news_id,
    record_type = case when action = 'UPDATE_SOURCE' then 'NEWS_SOURCE' else 'NEWS_ARTICLE' end;

update public.news_audit_logs as log
set actor_name = users.full_name
from public.users
where users.user_id = log.actor_id;

update public.news_audit_logs as log
set record_title = coalesce(nullif(articles.suggested_title, ''), articles.original_title)
from public.news_articles as articles
where articles.id = log.record_id and log.record_type = 'NEWS_ARTICLE';

update public.news_audit_logs
set record_id = substring(change_details from
    '^Source ([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}) saved; active=(?:true|false)$')::uuid
where record_type = 'NEWS_SOURCE';

update public.news_audit_logs as log
set record_title = sources.name
from public.government_sources as sources
where sources.id = log.record_id and log.record_type = 'NEWS_SOURCE';

alter table public.news_audit_logs
    drop constraint if exists news_audit_logs_news_id_fkey,
    add constraint news_audit_logs_news_id_fkey
        foreign key (news_id) references public.news_articles(id) on delete set null;

create index news_audit_logs_timestamp_id_idx on public.news_audit_logs (timestamp desc, id desc);
create index news_audit_logs_action_timestamp_id_idx on public.news_audit_logs (action, timestamp desc, id desc);

alter table public.news_audit_logs enable row level security;
revoke all on public.news_audit_logs from public;

do $$
declare
    api_role text;
begin
    for api_role in select rolname from pg_roles where rolname in ('anon', 'authenticated', 'service_role')
    loop
        execute format('revoke all on public.news_audit_logs from %I', api_role);
    end loop;
end $$;
