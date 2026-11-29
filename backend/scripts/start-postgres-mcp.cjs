const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { parse } = require('dotenv');
const { readFileSync } = require('node:fs');

const db = parse(readFileSync(path.join(__dirname, '../.env')));
const env = {
  ...process.env,
  PGHOST: db.DB_HOST,
  PGPORT: db.DB_PORT,
  PGDATABASE: db.DB_DATABASE,
  PGUSER: db.DB_USERNAME,
  PGPASSWORD: db.DB_PASSWORD,
};
const args = ['-y', '@modelcontextprotocol/server-postgres', 'postgresql:///'];
const windows = process.platform === 'win32';
const npxCli = path.join(path.dirname(process.execPath), 'node_modules/npm/bin/npx-cli.js');
const result = spawnSync(windows ? process.execPath : 'npx', windows ? [npxCli, ...args] : args, {
  stdio: 'inherit', env, windowsHide: true,
});
if (result.error) console.error('Could not start the Postgres MCP server:', result.error.code);
process.exitCode = result.status ?? 1;
