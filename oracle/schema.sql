-- PhD Tracker on Oracle Autonomous Database 23ai (the ClipDeck database), user PHD.
-- Each table keeps a record whole as native JSON, so arrays, booleans, nested lists and ''
-- round-trip exactly (a VARCHAR2 column would turn '' into NULL). lib/server/db.ts reads and
-- writes these; the app's zod schemas (lib/server/schemas.ts) validate every write.

-- 1) As ADMIN (Database Actions → SQL, or SQL*Plus with the wallet). Pick a strong password:
--    12–30 characters with upper, lower and a digit, no double quote.
create user PHD identified by "<choose-a-password>" default tablespace DATA quota 200M on DATA;
grant create session, create table to PHD;

-- 2) As PHD:
create table programs     (id varchar2(200) primary key, data json not null, updated_at timestamp default systimestamp not null);
create table scholarships (id varchar2(200) primary key, data json not null, updated_at timestamp default systimestamp not null);
create table supervisors  (id varchar2(200) primary key, data json not null, updated_at timestamp default systimestamp not null);
create table referees     (id varchar2(200) primary key, data json not null, updated_at timestamp default systimestamp not null);
