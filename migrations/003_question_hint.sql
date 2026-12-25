-- A short clue in words that brings the answer closer; empty means the question offers no hint.
alter table questions add column hint text not null default '';
