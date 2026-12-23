-- The three roles and the database. Once, as postgres:
--   sudo -u postgres psql -v ON_ERROR_STOP=1 -f deploy/postgres/setup.sql
-- No passwords here: `\password <role>` sets each one afterwards (06-deploy.md
-- §4); psql hashes it before sending, so it reaches no log and no file.

-- Owns the tables and runs the migrations. Its password is not kept on the server.
CREATE ROLE tabshora_owner LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE;
-- The server's own connection: rows only, no DDL, no DELETE or TRUNCATE on
-- the money tables (the migrations take those away).
CREATE ROLE tabshora_app LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE;
-- The nightly retention: SELECT and DELETE on three log tables.
CREATE ROLE tabshora_maintenance LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE CONNECTION LIMIT 2;

-- The built-in C.UTF-8 of PostgreSQL 17: the order of text does not depend on
-- the system's libc, so a backup restored on another Ubuntu has valid indexes.
CREATE DATABASE tabshora OWNER tabshora_owner ENCODING 'UTF8'
  LOCALE_PROVIDER builtin BUILTIN_LOCALE 'C.UTF-8' LOCALE 'C' TEMPLATE template0;

REVOKE ALL ON DATABASE tabshora FROM PUBLIC;
GRANT CONNECT ON DATABASE tabshora TO tabshora_app, tabshora_maintenance;
