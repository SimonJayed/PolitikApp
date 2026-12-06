create table if not exists public.admin_mutation_receipts (
    id uuid primary key,
    actor_id uuid not null,
    fingerprint varchar(64) not null,
    response text not null
);

alter table public.admin_mutation_receipts enable row level security;
