#!/bin/sh
set -e

if [ "$1" = "publisher" ]; then
  # With NODE_ENV=production, npm would skip the devDependencies of the sites.
  unset NODE_ENV
  export PORT=4000
  cd /publisher
  exec node server.mjs
fi

# No PgBouncer: DATABASE_URL serves as DIRECT_URL.
export DIRECT_URL="${DIRECT_URL:-${DATABASE_URL}}"

# Anon HS256 JWT from PGRST_JWT_SECRET unless set.
if [ -z "${POSTGREST_API_KEY}" ] && [ -n "${PGRST_JWT_SECRET}" ]; then
  export POSTGREST_API_KEY=$(node -e "
    const crypto = require('node:crypto');
    const h = Buffer.from(JSON.stringify({alg:'HS256',typ:'JWT'})).toString('base64url');
    const p = Buffer.from(JSON.stringify({role:'anon'})).toString('base64url');
    const sig = crypto.createHmac('sha256', process.env.PGRST_JWT_SECRET).update(h+'.'+p).digest('base64url');
    console.log(h+'.'+p+'.'+sig);
  ")
fi

echo "Running database migrations..."
/prisma/node_modules/.bin/prisma migrate deploy --schema=/app/prisma/schema.prisma

# PostgREST queries run as "anon". It keeps a schema cache, stale after a migration.
/prisma/node_modules/.bin/prisma db execute --stdin --url "${DIRECT_URL}" <<'SQL' || echo "Warning: could not grant the PostgREST role access to the database."
DO $$ BEGIN
  IF NOT EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname = 'anon') THEN
    CREATE ROLE anon NOLOGIN;
  END IF;
END $$;
GRANT USAGE ON SCHEMA public TO anon;
GRANT ALL ON ALL TABLES IN SCHEMA public TO anon;
GRANT ALL ON ALL SEQUENCES IN SCHEMA public TO anon;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON SEQUENCES TO anon;
NOTIFY pgrst, 'reload schema';
SQL

echo "Starting Webstudio builder..."
exec node /app/server.js
