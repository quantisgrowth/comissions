const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),vm=require('node:vm'),assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
const directory=fs.mkdtempSync(path.join(os.tmpdir(),'comissions-homologation-'));
const cfgKey='sb_publishable_fixture_not_a_real_key';
execFileSync(process.execPath,['scripts/build-homologation.cjs',directory],{env:{...process.env,COMISSIONS_HOMOLOGATION_PUBLISHABLE_KEY:cfgKey},stdio:'pipe'});
const context={};vm.createContext(context);vm.runInContext(fs.readFileSync(path.join(directory,'runtime-config.js'),'utf8'),context);
assert.equal(context.COMISSIONS_CONFIG.environment,'homologation');
assert.equal(context.COMISSIONS_CONFIG.supabaseUrl,'https://xcrmszvoqhqgbbdfsbqv.supabase.co');
assert.equal(context.COMISSIONS_CONFIG.publishableKey,cfgKey);
for(const name of ['index.html','admin.html']){const html=fs.readFileSync(path.join(directory,name),'utf8');const entry=name==='index.html'?'auth.js':'admin.js';assert(html.indexOf('runtime-config.js')<html.indexOf(entry));}
for(const name of ['auth.js','admin.js','automations.js','demonstrations.js','teams.js']){const code=fs.readFileSync(path.join(directory,name),'utf8');assert(!code.includes('dojpymvpdmuxbcxllwne'));assert(!code.includes('/rest/v1/'));}
assert(!fs.readFileSync(path.join(directory,'automations.js'),'utf8').includes("api('crm-webhook'"));
console.log('Verified isolated homologation artifact, environment-specific configuration, and server-only module access.');
