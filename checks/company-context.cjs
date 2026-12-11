const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const auth = fs.readFileSync('dist/auth.js', 'utf8');
const logic = auth.slice(auth.indexOf('function resolveCompanySelection('), auth.indexOf('async function loadCloud('));
const ctx = {
  cloudReady: false, currentUser: 'u1', company: 'all', rows: [],
  allowed() { return ctx.rows; },
  applyCloudResult(result) { ctx.rows = result.state.companies; ctx.currentUser = result.profile.id; ctx.cloudReady = true; ctx.company = 'all'; },
  render() {}, changeCompany(value) { ctx.company = value; }
};
vm.createContext(ctx);
vm.runInContext(logic, ctx);
const load = (companies, id='u1') => ctx.applyCloudResult({profile:{id},state:{companies:companies.map(id=>({id}))}});
load(['first']); assert.equal(ctx.company,'first');
ctx.changeCompany('all'); assert.equal(ctx.company,'first');
load(['first','second']); assert.equal(ctx.company,'first');
ctx.changeCompany('second'); load(['first','second']); assert.equal(ctx.company,'second');
load(['first','second'],'u2'); assert.equal(ctx.company,'all');
load([]); assert.equal(ctx.company,'all');
load(['other']); assert.equal(ctx.company,'other');
console.log('Verified single-company default, refresh, account change, empty and multiple-company contexts.');
