// Verification of SaaS multi-tenant provisioning, teams, and dynamic product rules.

const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { stripTypeScriptTypes } = require('node:module');

// Mock in-memory database
const tables = {
  cm_tenants: [
    { id: 't1', slug: 'empresa-alfa', name: 'Empresa Alfa', plan: 'standard', active: true, created_at: new Date().toISOString() }
  ],
  cm_profiles: [
    { id: 'super1', name: 'SuperAdmin Master', email: 'super@platform.com', role: 'Administrador', is_superadmin: true, all_companies: true, companies: [], active: true },
    { id: 'seller1', name: 'Vendedor 1', email: 'seller@alfa.com', role: 'Vendedor', is_superadmin: false, tenant_id: 't1', all_companies: false, companies: ['one'], active: true },
    { id: 'gestor1', name: 'Gestor Alfa', email: 'gestor@alfa.com', role: 'Gestor', is_superadmin: false, tenant_id: 't1', all_companies: false, companies: ['one'], active: true }
  ],
  cm_teams: [],
  cm_state: [{id:1,data:{companies:[{id:'one'}],products:[{id:'prod-enterprise-a',company:'one'},{id:'prod-enterprise-b',company:'one'}]}}],
  cm_team_members: [],
  cm_team_products: [],
  cm_commission_rules: [],
  cm_invites: [],
  cm_audit: []
};

function createMockDb() {
  return {
    async rpc(name,args){assert.equal(name,'cm_replace_team_products');const team=tables.cm_teams.find(t=>t.id===args.p_team);if(!team)return {error:Error('Time não encontrado')};const old=tables.cm_team_products.filter(x=>x.team_id!==team.id);tables.cm_team_products=[...old,...args.p_product_ids.map(product_id=>({tenant_id:team.tenant_id,team_id:team.id,product_id}))];return {error:null};},
    auth:{admin:{async getUserById(){return {data:{user:{email:'actual-login@example.test',last_sign_in_at:'2026-11-20T10:00:00Z'}}};}},async resetPasswordForEmail(email,options){assert.equal(email,'actual-login@example.test');assert.equal(options.redirectTo,'http://127.0.0.1:8000/');return {error:null};}},
    from(tableName) {
      let list = tables[tableName] || [];
      let filters = [];
      let selectFields = '*';
      let orderBy = null;
      let lastMutation = null;
      let isDelete = false;
      let pendingUpdate = null;
      function applyUpdate() {
        if (!pendingUpdate) return null;
        const changes = pendingUpdate;
        pendingUpdate = null;
        const updated = [];
        tables[tableName] = (tables[tableName] || []).map(item => {
          if (!filters.every(f => f(item))) return item;
          const next = {...item, ...changes};
          updated.push(next);
          return next;
        });
        return updated;
      }

      const query = {
        select(fields = '*') { selectFields = fields; return query; },
        eq(col, val) { filters.push((item) => item[col] === val); return query; },
        in(col, vals) { filters.push((item) => vals.includes(item[col])); return query; },
        order(col) { orderBy = col; return query; },
        limit() { return query; },
        async single() {
          const res = await query.maybeSingle();
          if (!res.data) throw new Error('Not found');
          return res;
        },
        async maybeSingle() {
          const updated = applyUpdate();
          if (updated) return { data: updated[0] || null, error: null };
          if (lastMutation !== null) return { data: lastMutation, error: null };
          let rows = list.filter(item => filters.every(f => f(item)));
          return { data: rows[0] || null, error: null };
        },
        insert(data) {
          const items = Array.isArray(data) ? data : [data];
          const inserted = items.map(d => ({ id: d.id || 'id-' + Math.random().toString(36).slice(2), created_at: new Date().toISOString(), ...d }));
          tables[tableName] = [...(tables[tableName] || []), ...inserted];
          lastMutation = Array.isArray(data) ? inserted : inserted[0];
          return query;
        },
        update(data) {
          pendingUpdate = data;
          return query;
        },
        upsert(data) {
          const existing = (tables[tableName] || []).find(item => item.team_id === data.team_id && item.profile_id === data.profile_id);
          if (existing) {
            Object.assign(existing, data);
            lastMutation = existing;
            return query;
          }
          const item = { id: 'id-' + Math.random().toString(36).slice(2), ...data };
          tables[tableName] = [...(tables[tableName] || []), item];
          lastMutation = item;
          return query;
        },
        delete() {
          isDelete = true;
          return query;
        },
        then(resolve, reject) {
          const updated = applyUpdate();
          if (updated) return Promise.resolve({data: updated,error:null}).then(resolve,reject);
          if (isDelete) {
            tables[tableName] = (tables[tableName] || []).filter(item => !filters.every(f => f(item)));
            return Promise.resolve({ error: null }).then(resolve, reject);
          }
          let rows = list.filter(item => filters.every(f => f(item)));
          return Promise.resolve({ data: rows, error: null }).then(resolve, reject);
        }
      };
      return query;
    }
  };
}

const mockDb = createMockDb();
const ctx = {
  crypto: require('node:crypto').webcrypto,
  TextEncoder,
  structuredClone,
  Date, URL, atob
};
vm.createContext(ctx);

// Load admin.ts and teams.ts
const adminSrc = stripTypeScriptTypes(fs.readFileSync('backend/admin.ts', 'utf8')).replace(/export /g, '');
const teamsSrc = stripTypeScriptTypes(fs.readFileSync('backend/teams.ts', 'utf8')).replace(/export /g, '');
vm.runInContext(adminSrc, ctx);
vm.runInContext(teamsSrc, ctx);

async function testSuite() {
  const superUser = tables.cm_profiles[0];
  const regularSeller = tables.cm_profiles[1];
  const gestor = tables.cm_profiles[2];

  const issueInvite = async (target, actor) => ({
    url: 'https://quantisgrowth.github.io/comissions/#invite=mocktoken',
    expires: new Date(Date.now() + 86400000).toISOString(),
    profile: target
  });

  // 1. Verify SuperAdmin Authorization
  const checkSuper = await ctx.handleAdmin(mockDb, superUser, { action: 'admin-check' }, issueInvite);
  assert.equal(checkSuper.superadmin, true);

  await assert.rejects(
    async () => ctx.handleAdmin(mockDb, regularSeller, { action: 'admin-check' }, issueInvite),
    /Acesso restrito/
  );

  // 2. Tenant Provisioning
  const newTenantRes = await ctx.handleAdmin(mockDb, superUser, {
    action: 'admin-tenant-save',
    tenant: {
      name: 'Cliente Beta Cosméticos',
      slug: 'beta-cosmeticos',
      legal_name: 'Beta Cosméticos Ltda',
      document_cnpj: '12.345.678/0001-90',
      plan: 'pro',
      active: true
    }
  }, issueInvite);

  assert.equal(newTenantRes.saved, true);
  assert.equal(newTenantRes.tenant.slug, 'beta-cosmeticos');
  assert.equal(newTenantRes.tenant.plan, 'pro');

  // List Tenants
  const listRes = await ctx.handleAdmin(mockDb, superUser, { action: 'admin-tenants-list' }, issueInvite);
  assert.equal(listRes.tenants.length >= 2, true);

  // 3. Provision Tenant Owner / Admin
  const ownerInvite = await ctx.handleAdmin(mockDb, superUser, {
    action: 'admin-tenant-owner-invite',
    tenantId: newTenantRes.tenant.id,
    name: 'Carlos Dono da Beta',
    email: 'carlos@beta.com'
  }, issueInvite);

  assert.ok(ownerInvite.url.includes('#invite='));
  assert.equal(ownerInvite.profile.role, 'Administrador');
  assert.equal(ownerInvite.profile.tenant_id, newTenantRes.tenant.id);

  // Editing the human-readable slug never changes tenant ownership or member IDs.
  const editedTenant = await ctx.handleAdmin(mockDb, superUser, {
    action: 'admin-tenant-save',
    tenant: {...newTenantRes.tenant, slug: 'beta-novo'}
  }, issueInvite);
  assert.equal(editedTenant.tenant.id, newTenantRes.tenant.id);
  assert.equal(editedTenant.tenant.slug, 'beta-novo');
  assert.equal(tables.cm_profiles.find(p => p.id === ownerInvite.profile.id).tenant_id, newTenantRes.tenant.id);
  assert.ok(tables.cm_audit.some(a => a.action === 'admin-tenant-save' && a.target_id === newTenantRes.tenant.id));
  const commercial = await ctx.handleAdmin(mockDb,superUser,{action:'admin-tenant-save',tenant:{...editedTenant.tenant,admin_settings:{payment_status:'overdue',monthly_amount:150,discount_percent:10,user_limit:5}}},issueInvite);
  assert.equal(commercial.tenant.admin_settings.payment_status,'overdue');
  assert.equal(commercial.tenant.active,true);
  assert.equal(commercial.tenant.admin_settings.monthly_amount,150);
  await assert.rejects(()=>ctx.handleAdmin(mockDb,superUser,{action:'admin-tenant-save',tenant:{...editedTenant.tenant,admin_settings:{payment_status:'invalid'}}},issueInvite),/Status financeiro inválido/);
  await assert.rejects(()=>ctx.handleAdmin(mockDb,superUser,{action:'admin-tenant-save',tenant:{...editedTenant.tenant,admin_logo:'data:image/svg+xml;base64,AA=='}},issueInvite),/Logo inválido/);
  const owner=tables.cm_profiles.find(p=>p.id===ownerInvite.profile.id);owner.auth_id='auth-mock';owner.is_superadmin=false;
  const detail=await ctx.handleAdmin(mockDb,superUser,{action:'admin-tenant-detail',tenantId:newTenantRes.tenant.id},issueInvite);
  assert.equal(detail.administrators[0].email,'actual-login@example.test');
  await assert.rejects(()=>ctx.handleAdmin(mockDb,regularSeller,{action:'admin-owner-recovery',tenantId:newTenantRes.tenant.id,profileId:owner.id},issueInvite),/Acesso restrito/);
  assert.equal((await ctx.handleAdmin(mockDb,superUser,{action:'admin-owner-recovery',tenantId:newTenantRes.tenant.id,profileId:owner.id},issueInvite,'http://127.0.0.1:8000/')).requested,true);

  // 4. Commercial Teams per Product
  const newTeam = await ctx.handleTeams(mockDb, gestor, {
    action: 'team-save',
    team: {
      name: 'Time Outbound Enterprise',
      company_id: 'one',
      active: true
    }
  });
  assert.equal(newTeam.saved, true);
  assert.equal(newTeam.team.name, 'Time Outbound Enterprise');

  // Add Member to Team with role closer
  const memberAdd = await ctx.handleTeams(mockDb, gestor, {
    action: 'team-member-add',
    teamId: newTeam.team.id,
    profileId: regularSeller.id,
    role: 'closer'
  });
  assert.equal(memberAdd.saved, true);
  assert.equal(memberAdd.member.commercial_role, 'closer');

  // Associate Products to Team
  const productsSet = await ctx.handleTeams(mockDb, gestor, {
    action: 'team-products-set',
    teamId: newTeam.team.id,
    productIds: ['prod-enterprise-a', 'prod-enterprise-b']
  });
  assert.equal(productsSet.updated, true);

  // Configure Dynamic Commission Rule for this Product + Team + Closer
  const ruleSave = await ctx.handleTeams(mockDb, gestor, {
    action: 'commission-rule-save',
    rule: {
      product_id: 'prod-enterprise-a',
      team_id: newTeam.team.id,
      role_target: 'closer',
      first_fee_percent: 15,
      next_fee_percent: 8,
      setup_percent: 12,
      months: 12
    }
  });
  assert.equal(ruleSave.saved, true);
  assert.equal(ruleSave.rule.first_fee_percent, 15);
  assert.equal(ruleSave.rule.next_fee_percent, 8);
  await assert.rejects(()=>ctx.handleTeams(mockDb,gestor,{action:'commission-rule-save',rule:{...ruleSave.rule,id:null}}),/Já existe uma regra/);
  await assert.rejects(()=>ctx.handleTeams(mockDb,gestor,{action:'commission-rule-save',rule:{...ruleSave.rule,id:null,role_target:'invalid'}}),/Papel comercial inválido/);
  await assert.rejects(()=>ctx.handleTeams(mockDb,gestor,{action:'team-products-set',teamId:newTeam.team.id,productIds:['prod-enterprise-a','prod-enterprise-a']}),/Dados de produtos/);
  assert.equal(tables.cm_team_products.filter(x=>x.team_id===newTeam.team.id).length,2);

  // List teams as seller
  const sellerTeams = await ctx.handleTeams(mockDb, regularSeller, { action: 'teams-list' });
  assert.equal(sellerTeams.teams.length, 1);
  assert.equal(sellerTeams.teams[0].name, 'Time Outbound Enterprise');

  // Verify Password Visibility and Reset Capabilities in Client & Admin
  const authJs = fs.readFileSync('dist/auth.js', 'utf8');
  assert(authJs.includes('Esqueci minha senha'), 'auth.js must include password reset link');
  assert(authJs.includes("authScreen('forgot')"), 'auth.js must support forgot password view');
  assert(authJs.includes("authScreen('reset'"), 'auth.js must support password reset view');
  assert(authJs.includes("authRequest('recover'"), 'auth.js must trigger password recovery');

  const adminJs = fs.readFileSync('dist/admin.js', 'utf8');
  assert(adminJs.includes('Esqueci minha senha'), 'admin.js must include password reset link');
  assert(adminJs.includes('renderAdminForgot'), 'admin.js must support forgot password view');
  assert(adminJs.includes('renderAdminReset'), 'admin.js must support password reset view');
  assert(adminJs.includes('toggleAdminPassword'), 'admin.js must support password visibility toggle');

  // Test admin toggleAdminPassword execution
  const adminUi = {
    document: {
      getElementById: (id) => ({ type: 'password' })
    }
  };
  const mockInput = { type: 'password' };
  const mockButton = { textContent: 'Mostrar', setAttribute(k, v) { this[k] = v; } };
  const adminCtx = {
    document: { getElementById: (id) => mockInput },
    String: String
  };
  vm.createContext(adminCtx);
  vm.runInContext(adminJs.slice(adminJs.indexOf('function toggleAdminPassword'), adminJs.indexOf('function renderAdminLogin')), adminCtx);
  adminCtx.toggleAdminPassword('test', mockButton);
  assert.equal(mockInput.type, 'text');
  assert.equal(mockButton.textContent, 'Ocultar');
  assert.equal(mockButton['aria-pressed'], 'true');
  adminCtx.toggleAdminPassword('test', mockButton);
  assert.equal(mockInput.type, 'password');
  assert.equal(mockButton.textContent, 'Mostrar');
  assert.equal(mockButton['aria-pressed'], 'false');

  console.log('Verified SuperAdmin provisioning, Tenant Owner invite, Commercial Teams, Team Products, Dynamic Commission Rules and Password Reset/Visibility flows.');
}

testSuite().catch((err) => {
  console.error(err);
  process.exit(1);
});
