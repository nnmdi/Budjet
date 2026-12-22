#!/usr/bin/env bash
# Starts and destroys a new, loopback-only PostgreSQL cluster with temporary certificates.
# Requires PostgreSQL 17 (initdb, pg_ctl), openssl, and Node.js on PATH. Never uses DATABASE_URL.
set -euo pipefail
command -v initdb >/dev/null
command -v pg_ctl >/dev/null
command -v openssl >/dev/null
ROOT="$(mktemp -d /tmp/cashdiet-tls.XXXXXX)"
chmod 700 "$ROOT"
STARTED=0
cleanup() {
  if [[ "$STARTED" == 1 ]]; then pg_ctl -D "$ROOT/db" -m fast -w stop >/dev/null 2>&1 || true; fi
  rm -rf "$ROOT"
}
trap cleanup EXIT
PW="$(openssl rand -hex 24)"
printf '%s\n' "$PW" > "$ROOT/pw"
chmod 600 "$ROOT/pw"
openssl req -x509 -newkey rsa:2048 -nodes -days 1 -subj /CN=CashDiet-Test-CA -keyout "$ROOT/ca.key" -out "$ROOT/ca.crt" >/dev/null 2>&1
openssl req -x509 -newkey rsa:2048 -nodes -days 1 -subj /CN=Untrusted-Test-CA -keyout "$ROOT/wrong.key" -out "$ROOT/wrong.crt" >/dev/null 2>&1
openssl req -newkey rsa:2048 -nodes -subj /CN=localhost -keyout "$ROOT/server.key" -out "$ROOT/server.csr" >/dev/null 2>&1
printf 'subjectAltName=DNS:localhost\nextendedKeyUsage=serverAuth\n' > "$ROOT/server.ext"
openssl x509 -req -in "$ROOT/server.csr" -CA "$ROOT/ca.crt" -CAkey "$ROOT/ca.key" -CAcreateserial -days 1 -extfile "$ROOT/server.ext" -out "$ROOT/server.crt" >/dev/null 2>&1
chmod 600 "$ROOT/server.key"
initdb -D "$ROOT/db" --username=postgres --pwfile="$ROOT/pw" --auth=scram-sha-256 --no-locale >/dev/null
rm "$ROOT/pw"
PORT="$(node -e 'const s=require("node:net").createServer();s.listen(0,"127.0.0.1",()=>{console.log(s.address().port);s.close()})')"
pg_ctl -D "$ROOT/db" -l "$ROOT/postgres.log" -o "-h 127.0.0.1 -p $PORT -c unix_socket_directories= -c ssl=on -c ssl_cert_file=$ROOT/server.crt -c ssl_key_file=$ROOT/server.key" -w start
STARTED=1
export CASH_DIET_TEST_DATABASE_URL="postgres://postgres:$PW@localhost:$PORT/postgres"
export CASH_DIET_TEST_TLS_CA_FILE="$ROOT/ca.crt" CASH_DIET_TEST_TLS_WRONG_CA_FILE="$ROOT/wrong.crt"
export NODE_ENV=test LOCAL_SKIP_EMAIL_VERIFICATION=false
node --import tsx --test tests/postgres-tls.integration.ts
