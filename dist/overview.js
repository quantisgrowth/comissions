let overviewProposals = new Map();

function invalidateOverviewProposals() {
  overviewProposals = new Map();
}

function overviewProposalRows(companies) {
  const cache = overviewProposals;
  const key = JSON.stringify([currentUser, companies]);
  if (!cache.has(key)) {
    const result = {loading:true, error:false, rows:[]};
    cache.set(key, result);
    queueMicrotask(async () => {
      try {
        for (const id of companies) {
          const data = await proposalApi({action:'list', company:id});
          result.rows.push(...(data.proposals || []).filter(row => row.data.status !== 'archived'));
        }
      } catch {
        result.error = true;
      } finally {
        result.loading = false;
        if (cache === overviewProposals && page === 'Visão geral') render();
      }
    });
  }
  return cache.get(key);
}

function overviewChart(label, rows, format = String) {
  const max = Math.max(1, ...rows.map(([, value]) => value));
  return `<section class="panel overview-chart"><h2>${label}</h2>${rows.map(([name, value]) =>
    `<div class="overview-chart-row"><span>${esc(name)}</span><strong>${format(value)}</strong><div class="overview-track" aria-hidden="true"><i style="width:${Math.max(0, value / max * 100)}%"></i></div></div>`
  ).join('')}</section>`;
}

function overviewSeries(label, rows, format = String) {
  const max = Math.max(1, ...rows.map(([, value]) => value));
  return `<section class="panel overview-chart"><h2>${label}</h2><div class="overview-series">${rows.map(([month, value]) =>
    `<div class="overview-series-item"><strong>${format(value)}</strong><div class="overview-series-bar" aria-hidden="true"><i style="height:${Math.max(0, value / max * 100)}%"></i></div><span>${esc(month.split(' ')[0].slice(0, 3))}</span></div>`
  ).join('')}</div></section>`;
}

function overviewRevenue(rows) {
  const max = Math.max(1, ...rows.map(([, value]) => value));
  const points = rows.map(([, value], index) => [rows.length === 1 ? 250 : index * 500 / (rows.length - 1), 155 - value / max * 140]);
  const line = points.map(([x, y], index) => `${index ? 'L' : 'M'}${x},${y}`).join(' ');
  const area = `${line} L${points.at(-1)[0]},155 L${points[0][0]},155 Z`;
  return `<section class="panel overview-chart"><h2>Recebimentos por mês</h2>
    <div class="overview-revenue-total"><span class="small">Total no período exibido</span><strong>${money(rows.reduce((total, [, value]) => total + value, 0))}</strong></div>
    <svg class="overview-revenue-plot" viewBox="0 0 500 160" preserveAspectRatio="none" role="img" aria-label="Recebimentos por mês">
      <title>${esc(rows.map(([label, amount]) => `${label}: ${money(amount)}`).join(', '))}</title>
      <defs><linearGradient id="overviewRevenueFill" x1="0%" y1="0%" x2="0%" y2="100%"><stop stop-color="#9281ff" stop-opacity=".32"/><stop offset="1" stop-color="#9281ff" stop-opacity="0"/></linearGradient></defs>
      <path d="${area}" fill="url(#overviewRevenueFill)"/><path d="${line}" fill="none" stroke="#9281ff" stroke-width="2" vector-effect="non-scaling-stroke"/>
      ${points.map(([x,y]) => `<circle cx="${x}" cy="${y}" r="3" fill="#9281ff"/>`).join('')}
    </svg><div class="overview-revenue-labels">${rows.map(([label]) => `<span>${esc(label.split(' ')[0].slice(0,3))}</span>`).join('')}</div></section>`;
}

function overviewPriority(modules) {
  return ['Vendas aprovadas', 'Contratos ativos', 'MRR contratado', modules.includes('Recebíveis') ? 'Recebido' : 'ARR projetado'];
}

function overviewIntro(indicators, modules) {
  const priority = overviewPriority(modules);
  const icons = [ComissionsIcons.svg('proposal', 18), '<img src="assets/moodify/calendar.svg" alt="">', ComissionsIcons.svg('chart', 18), '<img src="assets/moodify/currency.svg" alt="">'];
  const summary = priority.map(label => indicators.find(item => item[0] === label));
  return `<div class="overview-intro"><section class="overview-greeting">
    ${title(moduleLabel('Visão geral'),'Acompanhe as demonstrações, vendas e resultados do acesso selecionado.')}
    <div class="overview-shortcuts">
      ${canSell() ? btn('+ Nova venda','newSale()') : ''}
      ${modules.includes('Demonstrações') ? btn('Agendamentos',"openDemoSubpage('pipeline')",true) : ''}
      ${modules.includes('Propostas') ? btn('Propostas',"openModuleDestination('Propostas','documents')",true) : ''}
    </div></section><div class="overview-highlights">${summary.map(([label, value, detail], index) =>
      `<div class="overview-highlight" title="${esc(detail)}"><span class="overview-symbol" aria-hidden="true">${icons[index]}</span><div><span class="small">${label}</span><strong>${value}</strong></div></div>`
    ).join('')}</div></div>`;
}

function renderOverview(contracts, totals) {
  const modules = accessibleModules();
  const companies = allowed().filter(c => company === 'all' || c.id === company);
  const contractIds = new Set(contracts.map(c => c.id));
  const sales = new Set(contracts.filter(c => (!c.reviewStatus || c.reviewStatus === 'approved') && (!c.start || c.start <= localToday())).map(c => c.saleId || c.id));
  const invoices = modules.includes('Recebíveis') ? (state.invoices || []).filter(i => !i.archived && contractIds.has(i.contractId)) : [];
  const paid = invoices.filter(i => i.paidAt);
  const open = invoices.filter(i => !i.paidAt);
  const overdue = open.filter(i => i.due && i.due < localToday());
  const indicators = [
    ['Vendas aprovadas', sales.size, 'Vendas únicas no contexto'],
    ['Contratos ativos', totals.n, 'Vendas com contrato ativo'],
    ['MRR contratado', money(totals.m), 'Receita recorrente mensal'],
    ['ARR projetado', money(totals.arr), 'MRR × 12 meses'],
    ['Ticket recorrente', money(totals.ticket), 'Por item recorrente ativo']
  ];
  const charts = [];
  if (modules.includes('Contratos')) {
    const salesByMonth = new Map();
    for (const contract of contracts) {
      if (!contract.start || !sales.has(contract.saleId || contract.id)) continue;
      const month = contract.start.slice(0, 7);
      if (!salesByMonth.has(month)) salesByMonth.set(month, new Set());
      salesByMonth.get(month).add(contract.saleId || contract.id);
    }
    if (salesByMonth.size) charts.push(overviewSeries('Vendas aprovadas por mês',
      [...salesByMonth].sort(([a], [b]) => a.localeCompare(b)).slice(-6).map(([month, ids]) => [periodLabel(month), ids.size])));
  }

  if (modules.includes('Demonstrações')) {
    if (!demosData.loaded && !demosLoading && !demosLoadError) fetchDemos().then(() => { if (page === 'Visão geral') render(); });
    if (demosData.loaded) {
      const demos = demosData.demos.filter(d => canAccess(d.company_id) && (company === 'all' || d.company_id === company));
      const metrics = demoDashboardMetrics(demos, [], canManage('Demonstrações'), currentUser);
      charts.push(overviewChart('Demonstrações', [
        ['Agendamentos registrados', demos.length], ['Realizadas', metrics.attended], ['Em trial', demos.filter(d => d.status === 'trial').length],
        ['Oportunidades ganhas', metrics.won], ['Oportunidades perdidas', metrics.lost]
      ]));
      indicators.push(['Comparecimento', metrics.eligible ? `${metrics.rate}%` : '—', 'Sobre reuniões realizadas ou vencidas']);
    } else {
      charts.push(`<section class="panel"><h2>Demonstrações</h2><p>${demosLoadError || 'Carregando demonstrações…'}</p></section>`);
    }
  }

  if (modules.includes('Propostas')) {
    const proposals = overviewProposalRows(companies.map(c => c.id));
    const statuses = [['draft','Rascunhos'], ['sent','Enviadas'], ['accepted','Aceitas'], ['declined','Recusadas']];
    charts.push(proposals.loading || proposals.error
      ? `<section class="panel"><h2>Propostas comerciais</h2><p>${proposals.loading ? 'Carregando propostas…' : 'Não foi possível carregar as propostas.'}</p></section>`
      : overviewChart('Propostas comerciais · até 200 por unidade', statuses.map(([status, label]) => [label, proposals.rows.filter(p => p.data.status === status).length])));
  }

  if (modules.includes('Recebíveis')) {
    indicators.push(['Recebido', money(sum(paid,'amount')), 'Pagamentos registrados'], ['A receber', money(sum(open,'amount')), 'Inclui cobranças vencidas']);
    const receivedByMonth = new Map();
    for (const invoice of paid) {
      const month = invoice.paidAt.slice(0, 7);
      receivedByMonth.set(month, (receivedByMonth.get(month) || 0) + Number(invoice.amount || 0));
    }
    if (receivedByMonth.size) charts.unshift(overviewRevenue(
      [...receivedByMonth].sort(([a], [b]) => a.localeCompare(b)).slice(-6).map(([month, value]) => [periodLabel(month), value])));
    const overdueIds = new Set(overdue.map(i => i.id));
    charts.push(overviewChart('Situação dos recebíveis', [
      ['Recebidos', sum(paid,'amount')], ['Em aberto a vencer', sum(open.filter(i => !overdueIds.has(i.id)),'amount')], ['Vencidos', sum(overdue,'amount')]
    ], money));
  }

  if (modules.includes('Comissões')) {
    const commissions = visibleLedger();
    charts.push(overviewChart('Comissões', [
      ['Pagas', sum(commissions.filter(e => e.paidAt),'amount')],
      ['Liberadas', sum(commissions.filter(e => !e.paidAt && commissionStatusLabel(e) === 'Liberada'),'amount')],
      ['Em processamento', sum(commissions.filter(e => commissionStatusLabel(e) === 'Em processamento'),'amount')],
      ['Previstas', sum(commissions.filter(e => !e.paidAt && commissionStatusLabel(e) === 'Prevista'),'amount')]
    ], money));
  }

  if (companies.length > 1) {
    charts.push(overviewChart('MRR por unidade', companies.map(c => [c.name, stats(contracts.filter(row => row.company === c.id)).m]), money));
  }

  const extra = indicators.filter(([label]) => !overviewPriority(modules).includes(label));
  return overviewIntro(indicators, modules)
    + (charts.length ? `<div class="overview-charts">${charts.slice(0,2).join('')}</div>` : '')
    + (charts.length > 2 || extra.length ? filterDisclosure('Mais indicadores',
      compactTotals(extra) + `<div class="overview-charts">${charts.slice(2).join('')}</div>`,{icon:'chart'}) : '')
    + (modules.includes('Contratos') ? `<section class="panel overview-recent"><h2>Contratos recentes</h2>${canManage() ? contractTable(contracts.slice(-5)) : personalContracts(contracts.slice(-5))}</section>` : '');
}
