create table if not exists public.admin_mutation_receipts (
    id varchar(73) primary key,
    fingerprint varchar(64) not null,
    response text not null
);

alter table public.admin_mutation_receipts enable row level security;
