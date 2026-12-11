// Commercial Teams and Dynamic Rules handler.
// Allows each company to have multiple products, and each product to have dedicated commercial teams and rules.

export async function handleTeams(db: any, p: any, input: any) {
  const tenantId = p.tenant_id || '00000000-0000-0000-0000-000000000001';
  const isManager = ['Administrador', 'Gestor'].includes(p.role);
  const access = (company: string) => p.all_companies || (p.companies || []).includes(company);
  async function authorizedTeam(id: string) {
    const {data,error}=await db.from('cm_teams').select('*').eq('tenant_id',tenantId).eq('id',id).maybeSingle();
    if(error||!data||!access(data.company_id)) throw Error('Time não autorizado.');
    return data;
  }

  if (input.action === 'teams-list') {
    // Gestores e Admins listam times do tenant; Vendedores listam apenas os times em que participam
    let teamsQuery = db.from('cm_teams').select('*').eq('tenant_id', tenantId);
    if(!p.all_companies) teamsQuery=teamsQuery.in('company_id',p.companies||[]);
    if (!isManager) {
      const { data: myMemberships, error:membershipError } = await db
        .from('cm_team_members')
        .select('team_id')
        .eq('profile_id', p.id)
        .eq('active', true);
      if(membershipError)throw Error('Não foi possível confirmar os times do vendedor.');
      const teamIds = (myMemberships || []).map((m: any) => m.team_id);
      if (!teamIds.length) return { teams: [], members: [], teamProducts: [], rules: [] };
      teamsQuery = teamsQuery.in('id', teamIds);
    }

    const [teamsRes, membersRes, productsRes, rulesRes] = await Promise.all([
      teamsQuery.order('name'),
      db.from('cm_team_members').select('*').eq('tenant_id', tenantId).eq('active', true),
      db.from('cm_team_products').select('*').eq('tenant_id', tenantId),
      db.from('cm_commission_rules').select('*').eq('tenant_id', tenantId)
    ]);

    if (teamsRes.error) {
      if (['42P01', 'PGRST205'].includes(teamsRes.error.code)) {
        return { teams: [], members: [], teamProducts: [], rules: [], legacy: true };
      }
      throw teamsRes.error;
    }

    if(membersRes.error||productsRes.error||rulesRes.error) throw Error('Não foi possível carregar os vínculos dos times.');
    const teams=teamsRes.data||[],teamIds=new Set(teams.map((t:any)=>t.id));
    const {data:state,error:stateError}=await db.from('cm_state').select('data').eq('id',1).single();
    if(stateError||!state) throw Error('Não foi possível carregar os produtos da organização.');
    const productIds=new Set((state.data.products||[]).filter((v:any)=>access(v.company)).map((v:any)=>String(v.id)));
    return {
      teams,
      members: (membersRes.data || []).filter((v:any)=>teamIds.has(v.team_id)),
      teamProducts: (productsRes.data || []).filter((v:any)=>teamIds.has(v.team_id)&&productIds.has(String(v.product_id))),
      rules: (rulesRes.data || []).filter((v:any)=>productIds.has(String(v.product_id))&&(v.team_id?teamIds.has(v.team_id):isManager))
    };
  }

  // Ações de modificação exigem Administrador ou Gestor
  if (!isManager) throw Error('Sem permissão para gerenciar times comerciais.');
  const {data:state,error:stateError}=await db.from('cm_state').select('data').eq('id',1).single();
  if(stateError||!state) throw Error('Não foi possível carregar os produtos da organização.');
  const productCompany=(id:any)=> (state.data.products||[]).find((v:any)=>String(v.id)===String(id))?.company;
  function authorizeProduct(id:any,company?:string) {
    const owner=productCompany(id);
    if(!owner||!access(owner)||(company&&owner!==company))throw Error('Produto não autorizado.');
    return owner;
  }

  if (input.action === 'team-save') {
    const t = input.team || {};
    const name = String(t.name || '').trim();
    const companyId = String(t.company_id || '').trim();
    if (name.length < 2 || name.length > 100) throw Error('Nome do time deve ter entre 2 e 100 caracteres.');
    if (!companyId) throw Error('Selecione a empresa vinculada ao time.');
    if(!(state.data.companies||[]).some((c:any)=>c.id===companyId))throw Error('Empresa inválida.');

    // Verificar se o usuário tem acesso à empresa informada
    if (!p.all_companies && !p.companies.includes(companyId)) {
      throw Error('Você não tem acesso a esta empresa.');
    }

    const fields = {
      tenant_id: tenantId,
      company_id: companyId,
      name,
      active: t.active !== false
    };

    let result: any;
    if (t.id) {
      const current=await authorizedTeam(t.id);
      if(current.company_id!==companyId)throw Error('A empresa vinculada ao time deve ser preservada.');
      const { data, error } = await db.from('cm_teams').update(fields).eq('id', t.id).eq('tenant_id', tenantId).select().single();
      if (error) throw error;
      result = data;
    } else {
      const { data, error } = await db.from('cm_teams').insert(fields).select().single();
      if (error) throw error;
      result = data;
    }

    await db.from('cm_audit').insert({ actor: p.id, action: 'team-save' });
    return { saved: true, team: result };
  }

  if (input.action === 'team-member-add') {
    const { teamId, profileId, role } = input;
    if (!teamId || !profileId) throw Error('Dados do membro inválidos.');
    const team=await authorizedTeam(teamId);
    const validRoles = ['closer', 'sdr', 'leader', 'bdr', 'account_manager'];
    const memberRole = validRoles.includes(role) ? role : 'closer';

    // Validar se o perfil pertence ao mesmo tenant
    const { data: memberProfile } = await db.from('cm_profiles').select('id, tenant_id, active, all_companies, companies').eq('id', profileId).maybeSingle();
    if (!memberProfile || (memberProfile.tenant_id && memberProfile.tenant_id !== tenantId)) {
      throw Error('Perfil não encontrado no tenant.');
    }
    if(!memberProfile.active||(!memberProfile.all_companies&&!(memberProfile.companies||[]).includes(team.company_id)))throw Error('Perfil não autorizado para a empresa do time.');

    const { data, error } = await db.from('cm_team_members').upsert({
      tenant_id: tenantId,
      team_id: teamId,
      profile_id: profileId,
      commercial_role: memberRole,
      active: true
    }, { onConflict: 'team_id, profile_id' }).select().single();

    if (error) throw error;
    await db.from('cm_audit').insert({ actor: p.id, action: 'team-member-add' });
    return { saved: true, member: data };
  }

  if (input.action === 'team-member-remove') {
    const { teamId, profileId } = input;
    await authorizedTeam(teamId);
    const { error } = await db
      .from('cm_team_members')
      .update({ active: false })
      .eq('tenant_id', tenantId)
      .eq('team_id', teamId)
      .eq('profile_id', profileId);
    if (error) throw error;
    await db.from('cm_audit').insert({ actor: p.id, action: 'team-member-remove' });
    return { removed: true };
  }

  if (input.action === 'team-products-set') {
    const { teamId, productIds } = input;
    if (!teamId || !Array.isArray(productIds)||productIds.some(id=>typeof id!=='string')||new Set(productIds).size!==productIds.length) throw Error('Dados de produtos do time inválidos.');
    const team=await authorizedTeam(teamId);
    for(const productId of productIds){authorizeProduct(productId,team.company_id);if((state.data.products||[]).find((v:any)=>v.id===productId)?.archived)throw Error('Item arquivado não pode ser liberado para novas vendas.');}

    const {error}=await db.rpc('cm_replace_team_products',{p_team:teamId,p_product_ids:productIds});
    if(error)throw error;
    return { updated: true };
  }

  if (input.action === 'commission-rule-save') {
    const r = input.rule || {};
    if (!r.product_id) throw Error('Produto não informado.');
    const owner=authorizeProduct(r.product_id);
    if((state.data.products||[]).find((v:any)=>v.id===r.product_id)?.archived)throw Error('Item arquivado não permite novas regras comerciais.');
    if(r.team_id){const team=await authorizedTeam(r.team_id);if(team.company_id!==owner)throw Error('Time e produto de empresas distintas.');}
    const validRoles = ['closer', 'sdr', 'leader', 'bdr', 'account_manager', 'dev', 'partner'];
    if(!validRoles.includes(r.role_target))throw Error('Papel comercial inválido.');
    const roleTarget = r.role_target;

    const fields = {
      tenant_id: tenantId,
      product_id: r.product_id,
      team_id: r.team_id || null,
      role_target: roleTarget,
      first_fee_percent: Number(r.first_fee_percent || 0),
      next_fee_percent: Number(r.next_fee_percent || 0),
      setup_percent: Number(r.setup_percent || 0),
      months: Number(r.months ?? 6)
    };

    if (![fields.first_fee_percent,fields.next_fee_percent,fields.setup_percent].every(Number.isFinite)||!Number.isInteger(fields.months)||fields.months<1||fields.months>120||fields.first_fee_percent < 0 || fields.first_fee_percent > 100 ||
        fields.next_fee_percent < 0 || fields.next_fee_percent > 100 ||
        fields.setup_percent < 0 || fields.setup_percent > 100) {
      throw Error('Percentuais devem estar entre 0% e 100%.');
    }
    const base=(state.data.products||[]).find((v:any)=>v.id===r.product_id)?.rules||{};
    if(fields.first_fee_percent+Number(base.devFirst||0)+Number(base.partner||0)>100||fields.next_fee_percent+Number(base.partner||0)>100||fields.setup_percent+Number(base.devSetup||0)>100)throw Error('A regra, somada às comissões de desenvolvimento e parceiros, ultrapassa 100%.');

    if(r.team_id){const existing=await db.from('cm_commission_rules').select('id').eq('tenant_id',tenantId).eq('product_id',r.product_id).eq('team_id',r.team_id).eq('role_target',roleTarget);if(existing.error)throw existing.error;if((existing.data||[]).some((v:any)=>v.id!==r.id))throw Error('Já existe uma regra para este produto, time e papel. Edite a regra existente.');}

    let saved: any;
    if (r.id) {
      const prior=await db.from('cm_commission_rules').select('*').eq('tenant_id',tenantId).eq('id',r.id).maybeSingle();
      if(prior.error||!prior.data)throw Error('Regra não encontrada.');
      authorizeProduct(prior.data.product_id);
      const { data, error } = await db.from('cm_commission_rules').update(fields).eq('id', r.id).eq('tenant_id', tenantId).select().single();
      if (error) throw error;
      saved = data;
    } else {
      const { data, error } = await db.from('cm_commission_rules').insert(fields).select().single();
      if (error) throw error;
      saved = data;
    }

    await db.from('cm_audit').insert({ actor: p.id, action: 'commission-rule-save' });
    return { saved: true, rule: saved };
  }

  if (input.action === 'commission-rule-delete') {
    const { ruleId } = input;
    if (!ruleId) throw Error('Regra inválida.');
    const prior=await db.from('cm_commission_rules').select('*').eq('tenant_id',tenantId).eq('id',ruleId).maybeSingle();
    if(prior.error||!prior.data)throw Error('Regra não encontrada.');
    authorizeProduct(prior.data.product_id);
    const { error } = await db.from('cm_commission_rules').delete().eq('id', ruleId).eq('tenant_id', tenantId);
    if (error) throw error;
    await db.from('cm_audit').insert({ actor: p.id, action: 'commission-rule-delete' });
    return { removed: true };
  }

  throw Error('Ação de times inválida.');
}

