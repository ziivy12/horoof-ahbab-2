-- Horoof schema. New work: this is not an export of the original (unavailable) database.
create table questions (
  id           text primary key,
  letter       text not null,
  text         text not null,
  fingerprint  text not null,
  answer       text not null,
  variants     jsonb not null default '[]'::jsonb,
  category     text not null,
  difficulty   text not null check (difficulty in ('easy','medium','hard')),
  status       text not null check (status in ('draft','published','disabled')),
  verification text not null default '',
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create index questions_status_letter_idx on questions (status, letter);
create index questions_category_idx on questions (category);
-- Two published questions can never share a normalized text.
create unique index questions_published_fingerprint_idx on questions (fingerprint) where status = 'published';

-- The state column holds the whole engine GameState, including the idempotent
-- processedCommandIds and the durable usedQuestionIds/usedQuestionFingerprints,
-- so game state, command history and question usage always commit together.
create table rooms (
  code           text primary key check (code ~ '^[0-9]{6}$'),
  local          boolean not null default false,
  host_key       text not null,
  revision       bigint not null default 0,
  state          jsonb not null,
  created_at     timestamptz not null default now(),
  last_active_at timestamptz not null default now()
);
create index rooms_last_active_idx on rooms (last_active_at);

create table room_participants (
  id        text primary key,
  room_code text not null references rooms(code) on delete cascade,
  name      text not null,
  team      text not null check (team in ('a','b')),
  joined_at timestamptz not null default now()
);
create index room_participants_room_idx on room_participants (room_code);

-- Only SHA-256 hashes of session tokens are stored.
create table room_sessions (
  token_hash     text primary key,
  room_code      text not null references rooms(code) on delete cascade,
  role           text not null check (role in ('host','player')),
  participant_id text references room_participants(id) on delete cascade,
  created_at     timestamptz not null default now()
);
create index room_sessions_room_idx on room_sessions (room_code);

create table solo_sessions (
  id         text primary key,
  token_hash text not null,
  state      jsonb not null,
  expires_at timestamptz not null
);
create index solo_sessions_expires_idx on solo_sessions (expires_at);
