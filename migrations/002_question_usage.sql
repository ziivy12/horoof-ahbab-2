-- How often each question has been shown, across all games. No foreign key: the preview
-- bank is re-seeded on every start with stable IDs, and the history must survive that.
create table question_usage (
  question_id  text primary key,
  uses         integer not null default 0,
  last_used_at timestamptz not null default now()
);
