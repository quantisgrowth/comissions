// Produces a rollback-only SQL regression fixture; never deploys or connects.
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const fixture = fs.readFileSync(path.join(root, 'checks/phase2-team-catalog-atomic.sql'), 'utf8');
const migration = fs.readFileSync(path.join(root, 'backend/phase2-team-catalog-atomic.sql'), 'utf8');
const routine = migration.match(/create or replace function[\s\S]*?end \$\$;/);
if (!routine || !fixture.includes('-- FUNCTION_UNDER_TEST')) throw Error('Missing routine or fixture marker');
const test = fixture.replace('-- FUNCTION_UNDER_TEST', () => routine[0].replaceAll('public.', 'pg_temp.').replace('create or replace function', 'create function'));
if (/\bpublic\./.test(test.replace(/^--.*$/gm, '')) || !test.trimEnd().endsWith('rollback;')) throw Error('Fixture is not isolated');
process.stdout.write(test);
