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

const overviewPeriods = {
  revenue: {from:'', to:'', group:'month'},
  sales: {from:'', to:'', group:'month'}
};

function overviewPeriod(key) {
  const today = localToday();
  const filter = overviewPeriods[key];
  return {
    from: filter.from || termsMonth(today.slice(0,7)+'-01', -5, 1),
    to: filter.to || today,
    group: filter.group
  };
}

function setOverviewPeriod(key, event) {
  event.preventDefault();
  const form = event.currentTarget;
  const {from,to} = Object.fromEntries(new FormData(form));
  if (from > to) {
    form.elements.to.setCustomValidity('A data final deve ser igual ou posterior à inicial.');
    form.elements.to.reportValidity();
    return;
  }
  Object.assign(overviewPeriods[key], {from,to});
  render();
  document.getElementById('overview-period-'+key)?.focus();
}

function setOverviewGroup(key, group) {
  overviewPeriods[key].group = group === 'day' ? 'day' : 'month';
  render();
  document.getElementById('overview-group-'+key)?.focus();
}

function overviewChartHeading(key, label) {
  const {from,to,group} = overviewPeriod(key);
  return `<div class="overview-chart-heading">
    <h2>${label} por ${group === 'day' ? 'dia' : 'mês'}</h2>
    <div class="overview-chart-filters">
      <details class="overview-period">
        <summary id="overview-period-${key}" title="${compactDate(from)} a ${compactDate(to)}">${ComissionsIcons.svg('calendar',14)} Período</summary>
        <form onsubmit="setOverviewPeriod('${key}',event)" oninput="this.elements.to.setCustomValidity('')">
          <label>De <input type="date" name="from" value="${esc(from)}" required></label>
          <label>Até <input type="date" name="to" value="${esc(to)}" required></label>
          <button type="submit" class="btn">Aplicar</button>
        </form>
      </details>
      <select id="overview-group-${key}" aria-label="Agrupar ${label.toLowerCase()} por" onchange="setOverviewGroup('${key}',this.value)">
        <option value="month" ${group==='month'?'selected':''}>Meses</option>
        <option value="day" ${group==='day'?'selected':''}>Dias</option>
      </select>
    </div>
  </div>`;
}

function overviewChartRows(key, entries) {
  const {from,to,group} = overviewPeriod(key);
  const buckets = new Map();
  const seen = new Set();
  for (const [day,value,id] of [...entries].sort(([a],[b]) => a.localeCompare(b))) {
    if (!day || day < from || day > to || (id && seen.has(id))) continue;
    if (id) seen.add(id);
    const date = group === 'day' ? day : day.slice(0,7);
    buckets.set(date, (buckets.get(date) || 0) + value);
  }
  return [...buckets].map(([date,value]) => [
    group === 'day' ? compactDate(date) : periodLabel(date),
    value,
    group === 'day' ? date.slice(8,10)+'/'+date.slice(5,7) : date.slice(5,7)+'/'+date.slice(2,4)
  ]);
}

function overviewSeries(rows) {
  const max = Math.max(1, ...rows.map(([, value]) => value));
  return `<section class="panel overview-chart">${overviewChartHeading('sales','Vendas aprovadas')}${rows.length
    ? `<div class="overview-plot-scroll"><div class="overview-series" style="min-width:${rows.length*39}px">${rows.map(([label,value,short]) =>
      `<div class="overview-series-item" title="${esc(label)}: ${value}"><strong>${value}</strong><div class="overview-series-bar" aria-hidden="true"><i style="height:${Math.max(0, value / max * 100)}%"></i></div><span>${short}</span></div>`
    ).join('')}</div></div>`
    : '<p class="small">Nenhuma venda aprovada no período.</p>'}</section>`;
}

function overviewRevenue(rows) {
  const total = rows.reduce((sum, [,value]) => sum + value,0);
  const header = overviewChartHeading('revenue','Recebimentos');
  if (!rows.length) return `<section class="panel overview-chart">${header}<p class="small">Nenhum recebimento no período.</p></section>`;
  const max = Math.max(1, ...rows.map(([, value]) => value));
  const points = rows.map(([, value], index) => [rows.length === 1 ? 250 : index * 500 / (rows.length - 1), 155 - value / max * 140]);
  const line = points.map(([x, y], index) => `${index ? 'L' : 'M'}${x},${y}`).join(' ');
  const area = `${line} L${points.at(-1)[0]},155 L${points[0][0]},155 Z`;
  return `<section class="panel overview-chart">${header}
    <div class="overview-revenue-total"><span class="small">Total no período exibido</span><strong>${money(total)}</strong></div>
    <div class="overview-plot-scroll"><div style="min-width:${rows.length*40}px">
    <svg class="overview-revenue-plot" viewBox="0 0 500 160" preserveAspectRatio="none" role="img" aria-label="Série de recebimentos">
      <title>${esc(rows.map(([label, amount]) => `${label}: ${money(amount)}`).join(', '))}</title>
      <defs><linearGradient id="overviewRevenueFill" x1="0%" y1="0%" x2="0%" y2="100%"><stop offset="0%" stop-color="#9281ff" stop-opacity=".32"/><stop offset="1" stop-color="#9281ff" stop-opacity="0"/></linearGradient></defs>
      <path d="${area}" fill="url(#overviewRevenueFill)"/><path d="${line}" fill="none" stroke="#9281ff" stroke-width="2" vector-effect="non-scaling-stroke"/>
      ${points.map(([x,y],index) => `<circle cx="${x}" cy="${y}" r="3" fill="#9281ff"><title>${esc(rows[index][0])}: ${money(rows[index][1])}</title></circle>`).join('')}
    </svg><div class="overview-revenue-labels ${rows.length===1?'overview-single-label':''}">${rows.map(([, ,short]) => `<span>${short}</span>`).join('')}</div></div></div></section>`;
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
  const approved = contracts.filter(c => (!c.reviewStatus || c.reviewStatus === 'approved') && (!c.start || c.start <= localToday()));
  const sales = new Set(approved.map(c => c.saleId || c.id));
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
    charts.push(overviewSeries(overviewChartRows('sales', approved.filter(c => c.start).map(c => [c.start,1,c.saleId || c.id]))));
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
    charts.unshift(overviewRevenue(overviewChartRows('revenue', paid.map(i => [i.paidAt,Number(i.amount || 0)]))));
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
