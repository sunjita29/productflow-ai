-- ProductFlow AI schema. All data is synthetic.
-- Run in the Supabase SQL editor or with `supabase db push`.

create table if not exists datasets (
  id uuid primary key,
  name text not null,
  description text,
  source text not null check (source in ('sample','upload')),
  product_count integer not null default 0,
  created_at timestamptz not null default now()
);

create table if not exists products (
  id uuid primary key,
  dataset_id uuid not null references datasets(id) on delete cascade,
  sku text not null,
  name text not null,
  category text,
  brand text,
  supplier_id text,
  lifecycle_stage text,
  target_launch_date date,
  target_markets text[] not null default '{}',
  gtin text,
  description text,
  weight_kg numeric,
  length_cm numeric,
  width_cm numeric,
  height_cm numeric,
  country_of_origin text,
  hs_code text,
  contains_battery boolean,
  battery_type text,
  ip_rating text,
  materials text,
  list_price_eur numeric,
  updated_at timestamptz not null default now(),
  unique (dataset_id, sku)
);

create table if not exists erp_records (
  id uuid primary key,
  dataset_id uuid not null references datasets(id) on delete cascade,
  erp_material_id text not null,
  sku text,
  weight_kg numeric,
  hs_code text,
  country_of_origin text,
  list_price_eur numeric,
  erp_status text
);

create table if not exists suppliers (
  id uuid primary key,
  dataset_id uuid not null references datasets(id) on delete cascade,
  supplier_id text not null,
  name text not null,
  country text,
  risk_tier text check (risk_tier in ('low','medium','high')),
  certifications text[] not null default '{}'
);

create table if not exists compliance_evidence (
  id uuid primary key,
  dataset_id uuid not null references datasets(id) on delete cascade,
  doc_id text not null,
  sku text not null,
  evidence_type text not null,
  issuer text,
  issued_date date,
  expiry_date date,
  review_status text check (review_status in ('approved','pending_review'))
);

-- Demonstration rules only. Not legal advice.
create table if not exists compliance_rules (
  id uuid primary key,
  rule_id text not null unique,
  name text not null,
  market text not null,
  categories text[] not null default '{}',
  requires_battery boolean not null default false,
  required_evidence_type text not null,
  rationale text not null,
  enabled boolean not null default true,
  demo boolean not null default true
);

create table if not exists agent_runs (
  id uuid primary key,
  dataset_id uuid not null references datasets(id) on delete cascade,
  mode text not null check (mode in ('claude','rules')),
  model text,
  status text not null,
  started_at timestamptz not null,
  completed_at timestamptz,
  duration_ms integer,
  products_analyzed integer not null default 0,
  products_skipped integer not null default 0,
  assessment jsonb,
  risk jsonb,
  scores jsonb,
  error text
);

create table if not exists agent_tasks (
  id uuid primary key,
  run_id uuid not null references agent_runs(id) on delete cascade,
  agent text not null,
  phase text not null,
  status text not null,
  mode_used text,
  started_at timestamptz,
  completed_at timestamptz,
  duration_ms integer,
  attempts integer not null default 0,
  input_tokens integer,
  output_tokens integer,
  input_summary text,
  output_summary text,
  validation_notes text[] not null default '{}',
  error text
);

create table if not exists findings (
  id uuid primary key,
  run_id uuid not null references agent_runs(id) on delete cascade,
  dataset_id uuid not null references datasets(id) on delete cascade,
  agent text not null,
  title text not null,
  description text not null,
  finding_type text not null check (finding_type in ('missing_information','verified_error','potential_risk')),
  severity text not null check (severity in ('critical','high','medium','low')),
  confidence numeric not null check (confidence between 0 and 1),
  evidence jsonb not null,
  check_ids text[] not null default '{}',
  affected_skus text[] not null default '{}',
  recommendation text not null,
  status text not null default 'open',
  launch_blocker boolean not null default false,
  priority_rank integer,
  guardrail_notes text[] not null default '{}',
  created_at timestamptz not null default now()
);

create table if not exists recommendations (
  id uuid primary key,
  finding_id uuid not null references findings(id) on delete cascade,
  run_id uuid not null references agent_runs(id) on delete cascade,
  dataset_id uuid not null references datasets(id) on delete cascade,
  action_type text not null,
  summary text not null,
  proposed_change jsonb,
  status text not null default 'pending' check (status in ('pending','approved','rejected')),
  reviewer text,
  review_note text,
  reviewed_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists actions (
  id uuid primary key,
  recommendation_id uuid not null references recommendations(id) on delete cascade,
  finding_id uuid not null references findings(id) on delete cascade,
  dataset_id uuid not null references datasets(id) on delete cascade,
  title text not null,
  owner text not null,
  due_date date,
  status text not null default 'todo' check (status in ('todo','in_progress','blocked','done')),
  resolution_note text,
  change_applied boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists audit_log (
  id uuid primary key,
  entity text not null,
  entity_id text not null,
  event text not null,
  actor text not null,
  detail jsonb not null default '{}',
  at timestamptz not null default now()
);

create index if not exists idx_products_dataset on products(dataset_id);
create index if not exists idx_erp_dataset on erp_records(dataset_id);
create index if not exists idx_evidence_dataset on compliance_evidence(dataset_id);
create index if not exists idx_findings_run on findings(run_id);
create index if not exists idx_findings_dataset on findings(dataset_id);
create index if not exists idx_tasks_run on agent_tasks(run_id);
create index if not exists idx_recs_dataset on recommendations(dataset_id);
create index if not exists idx_actions_dataset on actions(dataset_id);

-- RLS on: the app talks to Supabase with the service-role key from the server only.
-- Add per-user policies when Supabase Auth is introduced (see roadmap).
alter table datasets enable row level security;
alter table products enable row level security;
alter table erp_records enable row level security;
alter table suppliers enable row level security;
alter table compliance_evidence enable row level security;
alter table compliance_rules enable row level security;
alter table agent_runs enable row level security;
alter table agent_tasks enable row level security;
alter table findings enable row level security;
alter table recommendations enable row level security;
alter table actions enable row level security;
alter table audit_log enable row level security;
