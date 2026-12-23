-- Seifo CRM schema (idempotent). Runs on any Postgres 14+ (Supabase included).


create table if not exists users (
  id uuid primary key default gen_random_uuid(),
  email text not null unique,
  name text not null default '',
  password_hash text,
  role text not null default 'sales' check (role in ('owner','sales','leads','content','client_builder')),
  status text not null default 'active' check (status in ('invited','active','disabled')),
  invite_token text unique,
  invite_expires timestamptz,
  created_at timestamptz not null default now(),
  last_login_at timestamptz
);

create table if not exists companies (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  industry text,
  country text,
  city text,
  address text,
  phone text,
  whatsapp text,
  website text,
  has_website boolean not null default false,
  instagram text,
  facebook text,
  tiktok text,
  linkedin text,
  maps_url text,
  source text not null default 'manual' check (source in ('google_maps','instagram','manual','csv','other')),
  source_ref text,
  status text not null default 'new' check (status in (
    'new','researched','demo_ready','contacted','followup_1','followup_2','replied',
    'meeting_booked','meeting_confirmed','deposit_paid','in_progress','delivered','paid_full','lost','unsubscribed')),
  channel_pref text not null default 'email' check (channel_pref in ('email','instagram','whatsapp')),
  language text not null default 'ar-eg' check (language in ('ar-eg','ar-gulf','en')),
  rating numeric,
  reviews_count int,
  followers int,
  bio text,
  score int not null default 0,
  notes text,
  assigned_to uuid references users(id) on delete set null,
  unsubscribed boolean not null default false,
  last_contacted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists companies_source_ref_uq on companies(source, source_ref) where source_ref is not null;
create index if not exists companies_status_idx on companies(status);
create index if not exists companies_created_idx on companies(created_at desc);

create table if not exists contacts (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references companies(id) on delete cascade,
  name text,
  role text,
  email text,
  phone text,
  linkedin text,
  instagram text,
  email_status text not null default 'unknown' check (email_status in ('unknown','valid','risky','invalid')),
  is_primary boolean not null default true,
  created_at timestamptz not null default now()
);
create index if not exists contacts_company_idx on contacts(company_id);
create index if not exists contacts_email_idx on contacts(lower(email));

create table if not exists demos (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references companies(id) on delete cascade,
  slug text not null unique,
  config jsonb not null default '{}'::jsonb,
  status text not null default 'live' check (status in ('live','archived')),
  views int not null default 0,
  first_viewed_at timestamptz,
  last_viewed_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists demos_company_idx on demos(company_id);

create table if not exists messages (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references companies(id) on delete cascade,
  contact_id uuid references contacts(id) on delete set null,
  channel text not null check (channel in ('email','instagram','whatsapp')),
  direction text not null default 'out' check (direction in ('out','in')),
  step int not null default 0,
  subject text,
  body text not null default '',
  status text not null default 'draft' check (status in ('draft','approved','sent','failed','received','skipped')),
  scheduled_at timestamptz,
  sent_at timestamptz,
  opened boolean not null default false,
  replied boolean not null default false,
  reply_class text,
  provider_id text,
  error text,
  created_by text,
  created_at timestamptz not null default now()
);
create index if not exists messages_company_idx on messages(company_id, created_at);
create index if not exists messages_due_idx on messages(status, scheduled_at);

create table if not exists meetings (
  id uuid primary key default gen_random_uuid(),
  company_id uuid references companies(id) on delete set null,
  title text,
  starts_at timestamptz,
  link text,
  attendee_email text,
  confirmed boolean not null default false,
  attended boolean,
  outcome text,
  source text not null default 'manual',
  external_id text unique,
  created_at timestamptz not null default now()
);

create table if not exists client_projects (
  id uuid primary key default gen_random_uuid(),
  company_id uuid references companies(id) on delete set null,
  name text not null,
  repo text,
  repo_url text,
  vercel_project text,
  vercel_url text,
  supabase_project text,
  drive_folder_url text,
  status text not null default 'in_progress' check (status in ('in_progress','review','delivered','handed_over')),
  handed_over boolean not null default false,
  notes text,
  created_by text,
  created_at timestamptz not null default now()
);

create table if not exists payments (
  id uuid primary key default gen_random_uuid(),
  company_id uuid references companies(id) on delete set null,
  project_id uuid references client_projects(id) on delete set null,
  kind text not null default 'deposit' check (kind in ('deposit','balance','other')),
  amount numeric not null,
  currency text not null default 'EGP',
  paid_at timestamptz not null default now(),
  note text,
  logged_by text
);

create table if not exists proposals (
  id uuid primary key default gen_random_uuid(),
  platform text not null default 'upwork' check (platform in ('upwork','fiverr','other')),
  job_title text,
  job_text text not null,
  screening_questions text,
  budget text,
  extracted jsonb,
  proposal text,
  fiverr_version text,
  screening_answers text,
  portfolio_picks jsonb,
  status text not null default 'draft' check (status in ('draft','sent','replied','won','lost')),
  created_by text,
  created_at timestamptz not null default now()
);

create table if not exists posts (
  id uuid primary key default gen_random_uuid(),
  type text not null default 'post' check (type in ('post','carousel','story','reel')),
  idea text not null,
  captions jsonb not null default '{}'::jsonb,
  script text,
  media_urls jsonb not null default '[]'::jsonb,
  platforms text[] not null default '{instagram}',
  status text not null default 'idea' check (status in ('idea','written','designed','approved','published','rejected')),
  note text,
  scheduled_at timestamptz,
  published_at timestamptz,
  publish_result jsonb,
  created_by text,
  created_at timestamptz not null default now()
);

create table if not exists social_stats (
  id uuid primary key default gen_random_uuid(),
  platform text not null,
  date date not null,
  followers int,
  reach int,
  impressions int,
  engagement numeric,
  posts_count int,
  raw jsonb,
  unique (platform, date)
);

create table if not exists agent_runs (
  id uuid primary key default gen_random_uuid(),
  agent text not null,
  status text not null default 'running' check (status in ('running','succeeded','failed')),
  input jsonb,
  output jsonb,
  external_id text,
  error text,
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  created_by text
);
create index if not exists agent_runs_started_idx on agent_runs(started_at desc);

create table if not exists activity_log (
  id bigserial primary key,
  actor_type text not null default 'user' check (actor_type in ('user','agent','system')),
  actor text,
  action text not null,
  entity text,
  entity_id text,
  meta jsonb,
  created_at timestamptz not null default now()
);
create index if not exists activity_created_idx on activity_log(created_at desc);

create table if not exists settings (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now()
);

-- OAuth tokens and API keys pasted in Connectors. Values are AES-GCM encrypted by the app before they get here.
create table if not exists integrations (
  provider text primary key,
  secret text,
  meta jsonb,
  status text not null default 'disconnected',
  last_error text,
  updated_at timestamptz not null default now()
);

create table if not exists chat_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references users(id) on delete cascade,
  title text,
  messages jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists suppression (
  email text primary key,
  reason text,
  created_at timestamptz not null default now()
);

-- Defense in depth: the app connects with the owner role (bypasses RLS), but enabling RLS with no policies
-- means Supabase's public REST/anon key can never read or write any of these tables.
do $$
declare t text;
begin
  for t in select unnest(array['users','companies','contacts','demos','messages','meetings','client_projects','payments',
    'proposals','posts','social_stats','agent_runs','activity_log','settings','integrations','chat_sessions','suppression'])
  loop
    execute format('alter table %I enable row level security', t);
  end loop;
end $$;

-- Pull requests of the old Builder. Nothing writes here any more; the rows stay as a record.
create table if not exists change_requests (
  id uuid primary key default gen_random_uuid(),
  scope text not null default 'hq' check (scope in ('hq','clients')),
  repo text not null,
  pr_number int not null,
  pr_url text not null,
  branch text,
  head_sha text,
  title text not null,
  summary text,
  status text not null default 'open' check (status in ('open','merged','reverted','closed')),
  preview_url text,
  revert_of uuid references change_requests(id) on delete set null,
  created_by text,
  created_at timestamptz not null default now()
);
alter table change_requests enable row level security;

-- ───── Clients, follow-ups, finances ─────
alter table companies add column if not exists is_client boolean not null default false;
alter table meetings add column if not exists ends_at timestamptz;
alter table meetings add column if not exists notes text;
alter table meetings add column if not exists cancelled boolean not null default false;
alter table payments add column if not exists method text;

create table if not exists followups (
  id uuid primary key default gen_random_uuid(),
  company_id uuid references companies(id) on delete cascade,
  title text not null,
  channel text not null default 'call' check (channel in ('call','whatsapp','email','instagram','meeting','other')),
  due_at timestamptz not null,
  done_at timestamptz,
  note text,
  created_by text,
  created_at timestamptz not null default now()
);
create index if not exists followups_due_idx on followups(due_at) where done_at is null;
create index if not exists followups_company_idx on followups(company_id);

create table if not exists expenses (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  category text not null default 'other',
  amount numeric not null check (amount > 0),
  currency text not null default 'EGP',
  spent_at timestamptz not null default now(),
  note text,
  logged_by text
);

-- A payment request is a private link (/pay/<token>) that shows a client how much to pay and where.
-- The CRM never touches the money: the client pays you directly and you confirm it arrived.
create table if not exists payment_requests (
  id uuid primary key default gen_random_uuid(),
  token text not null unique,
  company_id uuid references companies(id) on delete set null,
  title text not null,
  amount numeric not null check (amount > 0),
  currency text not null default 'EGP',
  kind text not null default 'deposit' check (kind in ('deposit','balance','other')),
  status text not null default 'open' check (status in ('open','submitted','paid','cancelled')),
  payer_method text,
  payer_ref text,
  submitted_at timestamptz,
  paid_at timestamptz,
  created_by text,
  created_at timestamptz not null default now()
);
create index if not exists payment_requests_company_idx on payment_requests(company_id);

alter table followups enable row level security;
alter table expenses enable row level security;
alter table payment_requests enable row level security;

-- ── LinkedIn leads and lead study ──
alter table companies drop constraint if exists companies_source_check;
alter table companies add constraint companies_source_check check (source in ('google_maps','instagram','linkedin','manual','csv','other'));
alter table companies drop constraint if exists companies_channel_pref_check;
alter table companies add constraint companies_channel_pref_check check (channel_pref in ('email','instagram','whatsapp','linkedin'));
alter table messages drop constraint if exists messages_channel_check;
alter table messages add constraint messages_channel_check check (channel in ('email','instagram','whatsapp','linkedin'));
alter table followups drop constraint if exists followups_channel_check;
alter table followups add constraint followups_channel_check check (channel in ('call','whatsapp','email','instagram','linkedin','meeting','other'));
alter table companies add column if not exists facts jsonb;
alter table companies add column if not exists study jsonb;
alter table demos add column if not exists html text;

create table if not exists builds (
  id uuid primary key default gen_random_uuid(),
  kind text not null default 'site' check (kind in ('site','demo','task')),
  company_id uuid references companies(id) on delete set null,
  name text not null,
  folder text not null,
  prompt text not null,
  model text,
  effort text,
  session_id text,
  status text not null default 'running' check (status in ('running','done','failed')),
  log text not null default '',
  result text,
  created_by text,
  created_at timestamptz not null default now(),
  finished_at timestamptz
);
create index if not exists builds_created_idx on builds(created_at desc);
alter table builds add column if not exists repo text;
alter table builds add column if not exists scope text;
alter table builds drop constraint if exists builds_kind_check;
alter table builds add constraint builds_kind_check check (kind in ('site','demo','task','repo'));
alter table builds enable row level security;

-- ── "Create an account" on the sign-in page: waits as pending until the owner approves ──
alter table users drop constraint if exists users_role_check;
alter table users add constraint users_role_check check (role in ('owner','partner','sales','finance','leads','content','client_builder'));
alter table users drop constraint if exists users_status_check;
alter table users add constraint users_status_check check (status in ('invited','pending','active','disabled'));

-- ── Notifications (bell, email, phone) ──
create table if not exists notifications (
  id uuid primary key default gen_random_uuid(),
  kind text not null,
  title text not null,
  body text,
  href text,
  emailed_at timestamptz,
  read_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists notifications_created_idx on notifications(created_at desc);
alter table notifications enable row level security;
-- Private ones are about the owner's own mailbox, phone or devices. A partner does not see them. Everybody has read their own.
alter table notifications add column if not exists personal boolean not null default false;
alter table notifications add column if not exists read_by uuid[] not null default '{}';

-- One row per phone or browser that allowed notifications.
create table if not exists push_devices (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  endpoint text not null unique,
  keys jsonb not null,
  created_at timestamptz not null default now()
);
alter table push_devices enable row level security;

-- ── Content agent: videos from this computer, and the posts already on your accounts ──
create table if not exists videos (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  path text not null unique,
  size bigint,
  facts jsonb,
  analysis jsonb,
  status text not null default 'running' check (status in ('running','done','failed')),
  error text,
  created_by text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists videos_updated_idx on videos(updated_at desc);
alter table videos enable row level security;
alter table posts add column if not exists video_id uuid references videos(id) on delete set null;

create table if not exists social_posts (
  platform text not null,
  external_id text not null,
  title text,
  url text,
  kind text,
  posted_at timestamptz,
  duration_s int,
  views bigint,
  likes bigint,
  comments bigint,
  shares bigint,
  saves bigint,
  reach bigint,
  updated_at timestamptz not null default now(),
  primary key (platform, external_id)
);
alter table social_posts enable row level security;

-- A project cost (direct) comes off gross profit; everything else comes off net profit.
alter table expenses add column if not exists direct boolean not null default false;

-- ── Money that arrived: seen on a public blockchain, or in a message your phone forwarded. It counts only after you add it. ──
create table if not exists money_in (
  id uuid primary key default gen_random_uuid(),
  external_id text not null unique,
  source text not null,
  amount numeric not null check (amount > 0),
  currency text not null,
  sender text,
  ref text,
  arrived_at timestamptz not null default now(),
  status text not null default 'new' check (status in ('new','added','ignored')),
  payment_id uuid references payments(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists money_in_status_idx on money_in(status, arrived_at desc);
alter table money_in enable row level security;

-- ── Where money comes from: affiliate commissions, Shopify Partner, websites, consultations. ──
-- The websites are of two kinds. What was saved before is sorted once, by its name; after that the owner decides.
alter table client_projects add column if not exists scope text;
do $$ begin
  if not exists (select 1 from information_schema.columns where table_schema = current_schema() and table_name = 'client_projects' and column_name = 'kind') then
    alter table client_projects add column kind text not null default 'custom' constraint client_projects_kind_check check (kind in ('shopify','custom'));
    update client_projects set kind = 'shopify' where concat_ws(' ', name, scope) ~* 'shopify|شوبيفاي|شوبي فاي';
  end if;
end $$;
alter table payments add column if not exists source text not null default 'website_custom';
alter table payments drop constraint if exists payments_source_check;
update payments x set source = 'website_' || coalesce((select kind from client_projects where id = x.project_id), (select kind from client_projects where company_id = x.company_id order by created_at desc limit 1), 'custom') where source = 'website';
alter table payments alter column source set default 'website_custom';
alter table payments add constraint payments_source_check check (source in ('shopify_affiliate','shopify_partner','website_shopify','website_custom','consultation','other'));
alter table payments add column if not exists meeting_id uuid references meetings(id) on delete set null;
create index if not exists payments_paid_idx on payments(paid_at desc);
create index if not exists payments_company_idx on payments(company_id);
alter table payment_requests add column if not exists source text not null default 'website_custom';
alter table payment_requests drop constraint if exists payment_requests_source_check;
alter table payment_requests add column if not exists project_id uuid references client_projects(id) on delete set null;
update payment_requests x set source = 'website_' || coalesce((select kind from client_projects where id = x.project_id), (select kind from client_projects where company_id = x.company_id order by created_at desc limit 1), 'custom') where source = 'website';
alter table payment_requests alter column source set default 'website_custom';
alter table payment_requests add constraint payment_requests_source_check check (source in ('shopify_affiliate','shopify_partner','website_shopify','website_custom','consultation','other'));
alter table payment_requests add column if not exists meeting_id uuid references meetings(id) on delete set null;

-- Read from impact.com and Shopify Partner. Only approved ones count as money in.
create table if not exists earnings (
  external_id text primary key,
  source text not null check (source in ('shopify_affiliate','shopify_partner')),
  amount numeric not null,
  currency text not null,
  state text not null default 'approved' check (state in ('pending','approved','reversed')),
  kind text,
  label text,
  at timestamptz not null,
  updated_at timestamptz not null default now()
);
create index if not exists earnings_at_idx on earnings(source, at desc);
alter table earnings enable row level security;

-- ── Consultations: bookings from Cal.com, what they cost and who came. attended: yes = held, no = did not show up. ──
alter table meetings add column if not exists guest_name text;
alter table meetings add column if not exists guest_phone text;
alter table meetings add column if not exists event_type text;
alter table meetings add column if not exists price numeric;
alter table meetings add column if not exists currency text;
alter table meetings add column if not exists consultation boolean; -- empty = every booking from Cal.com is one
create index if not exists meetings_starts_idx on meetings(starts_at desc);
create index if not exists meetings_company_idx on meetings(company_id);

-- ── The deal: what was agreed with a client, for how much, and where the finished site is. ──
alter table client_projects add column if not exists scope text;
alter table client_projects add column if not exists price numeric;
alter table client_projects add column if not exists currency text not null default 'EGP';
alter table client_projects add column if not exists deposit numeric;
alter table client_projects add column if not exists due_at date;
alter table client_projects add column if not exists delivered_at timestamptz;
alter table client_projects add column if not exists closed_at timestamptz;
alter table client_projects add column if not exists lost_reason text;
alter table client_projects drop constraint if exists client_projects_status_check;
alter table client_projects add constraint client_projects_status_check check (status in ('offer','in_progress','review','delivered','handed_over','lost'));
create index if not exists client_projects_company_idx on client_projects(company_id, created_at desc);
-- A demo you built somewhere else. The CRM link still counts who opens it and then sends them there.
alter table demos add column if not exists url text;

-- ── Notes of a meeting: from the note taker that joins, or from the recorder of the CRM. ──
alter table meetings add column if not exists recording_id text; -- fathom:<id> or crm:<id>
alter table meetings add column if not exists recording_url text;
alter table meetings add column if not exists transcript text;
alter table meetings add column if not exists ai_notes jsonb;
create unique index if not exists meetings_recording_idx on meetings(recording_id) where recording_id is not null;
-- What the recorder has heard so far. Joined and emptied when the recording ends.
create table if not exists meeting_parts (
  meeting_id uuid not null references meetings(id) on delete cascade,
  part int not null,
  text text not null,
  at timestamptz not null default now(),
  primary key (meeting_id, part)
);
alter table meeting_parts enable row level security;

-- ── The laptop is the only admin. Other phones and computers of the owner wait here until the laptop lets them in. ──
create table if not exists owner_devices (
  id uuid primary key default gen_random_uuid(),
  token text not null unique, -- only its hash
  name text not null,
  status text not null default 'waiting' check (status in ('waiting','allowed','refused')),
  asked_at timestamptz,
  last_seen_at timestamptz,
  created_at timestamptz not null default now()
);
alter table owner_devices enable row level security;

-- Rows that were copied in keep their own numbers and do not move the counter. So it goes behind the highest one, and never back.
select setval('activity_log_id_seq', greatest((select coalesce(max(id), 1) from activity_log), (select last_value from activity_log_id_seq)));

-- What a project cost, so its real profit is known.
alter table expenses add column if not exists project_id uuid references client_projects(id) on delete set null;
create index if not exists expenses_project_idx on expenses (project_id) where project_id is not null;
-- Things that are paid again every month or year. On its day one becomes an expense by itself; `day` keeps the 31st after a short month.
create table if not exists subscriptions (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  amount numeric not null check (amount > 0),
  currency text not null default 'EGP',
  every text not null default 'month' check (every in ('month','year')),
  next_on date not null,
  day int not null,
  note text,
  active boolean not null default true,
  reminded_for date,
  created_at timestamptz not null default now()
);
alter table subscriptions enable row level security;
alter table expenses add column if not exists subscription_id uuid references subscriptions(id) on delete set null;

-- What came in the owner's own mailbox, so that a booking or a client in there is noticed. Only one line about each email is kept, never its text.
create table if not exists inbox (
  id text primary key,
  sender text,
  subject text,
  kind text not null default 'other' check (kind in ('booking','client','money','deadline','other')),
  summary text,
  event_at timestamptz,
  seen_at timestamptz not null default now()
);
alter table inbox enable row level security;

-- The reports Seifo writes by itself. One for every week (Friday to Thursday) and one for every month.
create table if not exists reports (
  id bigint generated always as identity primary key,
  kind text not null check (kind in ('weekly','monthly')),
  from_day date not null,
  to_day date not null,
  report text not null,
  plan jsonb not null default '[]',
  spoken text not null,
  numbers jsonb not null default '{}',
  made_at timestamptz not null default now(),
  unique (kind, from_day)
);
alter table reports enable row level security;

-- Every time Seifo rang the owner. The unique key keeps two servers from calling twice.
create table if not exists phone_calls (
  id bigint generated always as identity primary key,
  kind text not null check (kind in ('daily','weekly','monthly','now')),
  period text not null,
  attempt int not null,
  state text not null default 'placing' check (state in ('placing','placed','answered','missed','refused','rung')),
  call_id text,
  starts_at timestamptz not null,
  price numeric,
  error text,
  created_at timestamptz not null default now(),
  unique (kind, period, attempt)
);
alter table phone_calls enable row level security;
alter table inbox add column if not exists done_at timestamptz;

-- ───── Calls, invoices, what connectors cost, pictures of posts, details of a deal ─────
alter table phone_calls add column if not exists recording_url text;
alter table phone_calls add column if not exists transcript text;
alter table phone_calls add column if not exists summary text;
alter table phone_calls add column if not exists seconds int;
alter table phone_calls drop constraint if exists phone_calls_kind_check;
alter table phone_calls add constraint phone_calls_kind_check check (kind in ('daily','weekly','monthly','now','talk'));
alter table payment_requests add column if not exists number bigint generated by default as identity;
alter table payment_requests add column if not exists client_name text;
alter table payment_requests add column if not exists due_at date;
alter table payment_requests add column if not exists told_late boolean not null default false;
alter table expenses add column if not exists connector text;
alter table subscriptions add column if not exists connector text;
alter table social_posts add column if not exists picture_url text;
alter table social_posts add column if not exists picture bytea;
alter table client_projects add column if not exists details jsonb not null default '{}'::jsonb;
alter table social_posts add column if not exists watch jsonb;
