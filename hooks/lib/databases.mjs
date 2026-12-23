// Local databases are free to use. On any other database the agent may only read.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]', '0.0.0.0', 'host.docker.internal',
  // Usual service names in a local compose file.
  'db', 'database', 'postgres', 'mysql', 'mariadb', 'mongo', 'mongodb', 'redis']);
const FILE_CLIENTS = new Set(['sqlite3', 'duckdb']);
const SQL_CLIENTS = new Set(['psql', 'mysql', 'mariadb', 'sqlcmd', 'clickhouse', 'clickhouse-client', 'cockroach', 'bq', 'snowsql']);
const ADMIN_TOOLS = new Set(['dropdb', 'createdb', 'pg_restore', 'mysqladmin', 'mongorestore']);
const ALWAYS_REMOTE = new Set(['bq', 'snowsql']);
const REMOTE_SHELLS = new Set(['kubectl', 'ssh', 'heroku', 'fly', 'flyctl', 'railway']);
const RUNNERS = new Set(['npx', 'pnpx', 'bunx', 'npm', 'pnpm', 'yarn', 'bun', 'bundle', 'php', 'python', 'python3', 'uv', 'poetry', 'mix', 'rake',
  'rails', 'artisan', 'manage.py', 'prisma', 'sequelize', 'sequelize-cli', 'typeorm', 'drizzle-kit', 'knex', 'alembic', 'flyway', 'supabase', 'wrangler']);

const RESETS = /\bprisma migrate reset\b|\bprisma db push\b.*--(force-reset|accept-data-loss)|\bdb:(drop|reset|purge|wipe|migrate:reset|schema:load)\b|\bmigrate:(fresh|reset|refresh)\b|manage\.py (flush|reset_db)\b|\bschema:drop\b|\becto\.(drop|reset)\b|\bflyway\b.*\bclean\b/;
const MIGRATIONS = /\bprisma (migrate (deploy|dev|resolve)|db (push|seed|execute))\b|\bdb:(migrate|seed|rollback)\b|\bartisan migrate\b|manage\.py (migrate|loaddata)\b|\bmigration:(run|revert)\b|\bdrizzle-kit (push|migrate)\b|\bknex\b.*\b(migrate|seed):|\balembic\b.*\b(upgrade|downgrade)\b|\becto\.(migrate|rollback)\b|\bflyway\b.*\bmigrate\b/;

const URL_NAMES = /^(DATABASE_URL|DIRECT_URL|DB_URL|POSTGRES_URL|MYSQL_URL|MONGODB_URI|MONGO_URL|REDIS_URL|PGHOST|DB_HOST|MYSQL_HOST)$/;
const ENV_FILES = ['.env.local', '.env.development.local', '.env.development', '.env'];

function parseAssignment(line) {
  const match = /^\s*(?:export\s+)?([A-Za-z_]\w*)\s*=\s*(.*?)\s*$/.exec(line);
  return match ? [match[1], match[2].replace(/^(['"])(.*)\1$/, '$2')] : null;
}

// Settings the command would see. Values are only used to find the host and are never printed.
function settings(command, cwd) {
  const found = {};
  for (const file of [...ENV_FILES].reverse()) {
    try {
      Object.assign(found, Object.fromEntries(readFileSync(join(cwd, file), 'utf8').split('\n').map(parseAssignment).filter(Boolean)));
    } catch { /* no such file */ }
  }
  return { fromFiles: found, fromShell: { ...process.env, ...Object.fromEntries(command.assignments.map(parseAssignment).filter(Boolean)) } };
}

function hostOf(value) {
  const url = /^[a-z][\w+.-]*:\/\/(?:[^@/]*@)?(\[[^\]]+\]|[^:/?,]*)/i.exec(value);
  if (url) return url[1] || 'localhost';
  const pair = /(?:^|\s)host=(\S+)/.exec(value);
  return pair ? pair[1] : null;
}
const isLocal = (host) => host.startsWith('/') || LOCAL_HOSTS.has(host.toLowerCase());

function optionValue(args, name) {
  // In psql, redis-cli, and similar tools -h is the host. mysql also accepts "-hHOST".
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (['-h', '--host', '--hostname', '-S', '--url'].includes(arg)) return args[i + 1] ?? '';
    const joined = /^--(?:host|hostname|url)=(.*)$/.exec(arg) ?? (/^(mysql|mariadb|mysqladmin)$/.test(name) ? /^-h(.+)$/.exec(arg) : null);
    if (joined) return joined[1];
  }
  return null;
}

// Where a database client connects: true for local, false for remote or unknown.
function connectsLocally(command, cwd) {
  const { name, args } = command;
  if (FILE_CLIENTS.has(name)) return true;
  if (ALWAYS_REMOTE.has(name)) return false;
  const { fromShell, fromFiles } = settings(command, cwd);
  const expand = (value) => value.replace(/\$\{?([A-Za-z_]\w*)\}?/g, (all, key) => fromShell[key] ?? fromFiles[key] ?? all);

  const option = optionValue(args, name);
  if (option !== null) {
    const value = expand(option);
    return isLocal(hostOf(value) ?? value);
  }
  for (const arg of args) {
    if (/\s(select|insert|update|delete|drop|create|alter|truncate)\s/i.test(` ${arg} `)) continue;
    const value = expand(arg);
    const host = hostOf(value);
    if (host !== null) return isLocal(host);
    if (/^\$/.test(value)) return false;
  }
  const inherited = /^(psql|dropdb|createdb|pg_restore)$/.test(name) ? fromShell.PGHOST : /^(mysql|mariadb|mysqladmin)$/.test(name) ? fromShell.MYSQL_HOST : null;
  return !inherited || isLocal(inherited);
}

// Where a framework's database tool connects: 'local', 'remote', or 'unknown'.
function projectTarget(command, cwd) {
  const { fromShell, fromFiles } = settings(command, cwd);
  if (/^prod/i.test(fromShell.RAILS_ENV ?? fromShell.NODE_ENV ?? fromShell.APP_ENV ?? fromShell.MIX_ENV ?? '')) return 'remote';
  // The shell wins over files, as it does in the frameworks themselves.
  for (const source of [fromShell, fromFiles]) {
    const hosts = Object.entries(source).filter(([key, value]) => URL_NAMES.test(key) && value).map(([, value]) => hostOf(value) ?? value);
    if (hosts.length) return hosts.every(isLocal) ? 'local' : 'remote';
  }
  return 'unknown';
}

const withoutComments = (sql) => sql.replace(/--[^\n]*|\/\*[\s\S]*?\*\//g, ' ');
const WRITES = /\b(insert|update|delete|drop|truncate|alter|create|grant|revoke|merge|replace|copy|call|do|vacuum|reindex|refresh|set|lock)\b/i;
const READS = /^\s*(select|with|show|explain|describe|desc|table|values|\\(d|l|x|timing|conninfo)\S*)\b/i;

function onlyReads(sql) {
  const statements = withoutComments(sql).replace(/'(?:[^']|'')*'/g, "''").split(';').filter((part) => part.trim());
  return statements.length > 0 && statements.every((part) => READS.test(part) && !WRITES.test(part));
}

function sqlIn({ args, stdin, pipedFrom }) {
  const inline = args.flatMap((arg, i) => {
    if (['-c', '--command', '-e', '--execute', '-q', '-Q', '--query'].includes(args[i - 1])) return [arg];
    const joined = /^--(?:command|execute|query)=([\s\S]*)$/.exec(arg);
    return joined ? [joined[1]] : [];
  });
  const piped = pipedFrom ? [pipedFrom.name === 'echo' || pipedFrom.name === 'printf' ? pipedFrom.args.join(' ') : 'unknown', pipedFrom.stdin] : [];
  return [...inline, stdin, ...piped].join(';\n');
}

const REMOTE = 'This would change a database that is not local, or that cannot be confirmed as local. The agent may only read there.';
const UNKNOWN = 'This resets a database, and it cannot be confirmed as local. Set DATABASE_URL to the local database in the command, or ask the user to run it.';
const REDIS_READS = /^(get|mget|keys|scan|info|ttl|pttl|type|exists|dbsize|hget|hgetall|hkeys|lrange|llen|smembers|scard|zrange|zcard|strlen|ping|memory|object)$/i;

export function databases(command, { cwd }) {
  const { name, args, stdin } = command;

  // Look at the client that runs inside a container on this machine.
  if (name === 'docker' && args.includes('exec')) {
    const at = args.findIndex((arg) => SQL_CLIENTS.has(arg) || ADMIN_TOOLS.has(arg) || /^(redis-cli|mongo(sh)?)$/.test(arg));
    return at === -1 ? null : databases({ ...command, name: args[at], args: args.slice(at + 1) }, { cwd });
  }
  if (REMOTE_SHELLS.has(name)) {
    const text = [...args, stdin].join(' ');
    return /\b(psql|mysql|mariadb|pg:psql|mongosh?|redis-cli)\b/.test(text) && (WRITES.test(text) || /\bflush/i.test(text)) ? REMOTE : null;
  }
  if (SQL_CLIENTS.has(name)) return connectsLocally(command, cwd) || onlyReads(sqlIn(command)) ? null : REMOTE;
  if (ADMIN_TOOLS.has(name)) return connectsLocally(command, cwd) ? null : REMOTE;
  if (name === 'redis-cli' && !connectsLocally(command, cwd)) {
    const at = args.findIndex((arg, i) => !arg.startsWith('-') && !/^-(h|p|a|u|n)$/.test(args[i - 1] ?? ''));
    return at !== -1 && REDIS_READS.test(args[at]) ? null : REMOTE;
  }
  if (/^mongo(sh)?$/.test(name) && !connectsLocally(command, cwd)) {
    const text = [...args, stdin].join(' ');
    return args.includes('--eval') && !/insert|update|delete|drop|replace|remove|bulkWrite|create|rename/i.test(text) ? null : REMOTE;
  }

  if (RUNNERS.has(name)) {
    const line = [name, ...args].join(' ');
    if (/\bsupabase db (reset|push)\b/.test(line)) return /--(linked|db-url)|\bdb push\b/.test(line) && !/--local/.test(line) ? REMOTE : null;
    if (/\bwrangler d1 (execute|migrations apply)\b/.test(line)) return /--remote\b/.test(line) ? REMOTE : null;
    const resets = RESETS.test(line);
    if (resets || MIGRATIONS.test(line)) {
      const target = projectTarget(command, cwd);
      if (target === 'remote') return REMOTE;
      if (target === 'unknown' && resets) return UNKNOWN;
    }
  }
  return null;
}
