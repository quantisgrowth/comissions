const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict'),path=require('node:path');
const elements={};const ctx={Intl,Date,Math,TextEncoder,structuredClone,setTimeout:()=>{},queueMicrotask,window:{addEventListener(){}},proposalApi:async()=>({proposals:[]}),localStorage:{getItem:()=>null,setItem:()=>{}},document:{addEventListener(){},getElementById:id=>elements[id]||(elements[id]={innerHTML:'',close(){},showModal(){},querySelector(){return {}}})}};vm.createContext(ctx);vm.runInContext(fs.readFileSync('dist/contract-terms.js','utf8'),ctx);vm.runInContext(fs.readFileSync('dist/commission-schedule.js','utf8'),ctx);for(const f of ['icons.js','overview.js','app.js','sales.js','commission-pdf.js','demonstrations.js'])vm.runInContext(fs.readFileSync(path.join(__dirname,'../dist',f),'utf8'),ctx);const run=s=>vm.runInContext(s,ctx);run('demosData.loaded=true;state.companies.forEach(c=>c.commissionPayDay=1)');
assert.equal(run('state.contracts.length'),0);assert.equal(run('state.products.length'),0);assert.equal(run('state.goals.length'),0);
run("state.products.push({id:'demo',company:'quantis',name:'Produto de teste',type:'Recorrente',billingMode:'fixed',billingMonths:3,version:1,rules:{...zeroRules,first:20,next:5,setup:10,devFirst:5,devSetup:5}});var created=buildSale({company:'quantis',client:'Cliente fictício',date:'2026-01-01',due:'2026-01-31',cycles:3,items:[{product:'demo',value:100,setup:300,parts:3,seller:'admin',dev:'',partner:''}]});state.contracts.push(...created.contracts);state.invoices.push(...created.invoices)");
assert.equal(run('created.invoices.length'),6);assert.equal(run('created.invoices[1].due'),'2026-02-28');assert.equal(run('stats(created.contracts).m'),100);assert.equal(run("ledger().find(x=>x.invoice.id===created.invoices[0].id).amount"),20);assert.equal(run('ledger().filter(x=>x.released).length'),0);
run("created.invoices[0].paidAt='2026-01-31'");assert.equal(run('ledger().filter(x=>x.released).length'),1);run('setContractArchived(created.contracts[0].id,true)');assert.equal(run('scope().length'),0);run('setContractArchived(created.contracts[0].id,false)');assert.equal(run('scope().length'),1);
run("go('Visão geral')");assert(elements.app.innerHTML.includes('overview-highlights'));
for(const page of ['Empresas','Contratos','Recebíveis','Comissões','Produtos e regras','Metas','Usuários e acessos'])run(`go('${page}')`);assert(run('commissionPdfBytes(commissionReportData()).length>1000'));console.log('Verified empty public seed, billing, commission calculations, archived contracts, screens and PDF.');
run("created.invoices[1].paidAt='2026-02-28';var batchIds=ledger().filter(commissionPayable).map(x=>x.id);var beforePayments=JSON.stringify(state.commissionPayments);var batchEntries=prepareCommissionBatch(batchIds,'2026-03-01',['Pix','TED']);");assert.equal(run('batchEntries.length'),2);assert.equal(run('JSON.stringify(state.commissionPayments)'),run('beforePayments'));assert(run('batchEntries[0].detail.batchRequest===batchEntries[1].detail.batchRequest'));assert.equal(run('batchEntries[1].detail.method'),'TED');assert.throws(()=>run("prepareCommissionBatch(batchIds,'2026-01-01',['Pix','TED'])"));assert.throws(()=>run("prepareCommissionBatch(batchIds,'2026-03-01',['Pix',''])"));assert.throws(()=>run("prepareCommissionBatch([batchIds[0],batchIds[0]],'2026-03-01',['Pix','Pix'])"));console.log('Verified batch preparation has no partial client mutations and validates dates, methods and duplicate selection.');
assert.equal(run("goalActualFromSales({company:'quantis',period:'2026-01'}).actualClients"),1);assert.equal(run("goalActualFromSales({company:'quantis',period:'2026-02'}).actualClients"),0);assert.equal(run("goalActualFromSales({company:'quantis',period:'2026-01'}).actualRevenue"),100);assert.equal(run("goalActualFromSales({company:'quantis',period:'2026-02'}).actualRevenue"),100);assert.equal(run("goalActualFromSales({company:'another',period:'2026-01'}).actualRevenue"),0);assert.equal(run("goalActualFromSales({company:'quantis',period:'2025-12'}).actualMrr"),0);run("state.contracts.push({...created.contracts[0],id:99999,start:'2025-12-01',reviewStatus:'draft',status:'Pendente'});");assert.equal(run("goalActualFromSales({company:'quantis',period:'2026-01'}).actualClients"),1);assert(!fs.readFileSync('dist/app.js','utf8').includes("field('period','Mês e ano'"));assert(run("goalEditorYears('2045').includes('2045')"));console.log('Verified goal actuals by sale month, receipt month and company, excluding drafts, plus selectable goal years.');
run("var dated=buildSale({company:'quantis',client:'Datas distintas',date:'2026-01-01',due:'2026-01-31',items:[{product:'demo',value:100,setup:200,parts:2,seller:'admin',feePaidAt:'2026-01-15',setupPaidAt:'2026-01-20'}]});state.contracts.push(...dated.contracts);state.invoices.push(...dated.invoices);");
assert.equal(run("dated.invoices.find(i=>i.kind==='fee').paidAt"),'2026-01-15');
assert.equal(run("dated.invoices.find(i=>i.kind==='setup').paidAt"),'2026-01-20');
assert.equal(run("dated.invoices.find(i=>i.kind==='setup'&&i.part===2).paidAt"),null);
run("var cacheRows=withRenderFrame(()=>{var a=ledger();return a[0]===ledger()[0]});");assert(run('cacheRows'));
run("var outsideRows=ledger();dated.invoices[0].paidAt=null;");assert.notEqual(run('ledger()'),run('outsideRows'));
assert(run("withRenderFrame(()=>ledger().find(r=>r.invoice.id===dated.invoices[0].id).released===false)"));
console.log('Verified independent manager receipt dates and commission render cache invalidation between screen renders.');
run("var editTarget=dated.contracts[0];var first=dated.invoices.find(i=>i.kind==='fee'&&i.fee===1);var setupBefore=JSON.stringify(dated.invoices.filter(i=>i.kind==='setup'));var dateEdits=prepareContractDates(editTarget,{start:'2026-01-01',firstFeeDue:'2026-02-28',firstFeePaidAt:'2026-02-20',shiftFees:true});for(const u of dateEdits)Object.assign(u.invoice,u.values);");
assert.equal(run('first.due'),'2026-02-28');assert.equal(run('first.paidAt'),'2026-02-20');assert.equal(run("dated.invoices.find(i=>i.kind==='fee'&&i.fee===2).due"),'2026-03-28');assert.equal(run("JSON.stringify(dated.invoices.filter(i=>i.kind==='setup'))"),run('setupBefore'));
assert.throws(()=>run("prepareContractDates(editTarget,{start:'2026-01-01',firstFeeDue:'2026-03-10'})"));assert.throws(()=>run("prepareContractDates(editTarget,{start:'2026-01-01',firstFeePaidAt:'2099-01-01'})"));
run("editTarget.dev='admin';editTarget.rules.devSetup=10;var devRows=ledger().filter(r=>r.contract.id===editTarget.id&&r.invoice.kind==='setup'&&r.role==='dev-setup');");assert.equal(run('devRows.length'),2);assert.equal(run('devRows.reduce((n,r)=>n+r.amount,0)'),20);assert(run('devRows.every(r=>r.rate===10)'));assert(run("contractHistoryPanel(editTarget,[{source:'Fee 1',action:'edit',by:'admin',at:'2026-01-01T12:00:00Z',fields:['due'],before:{due:'2026-01-31'},after:{due:'2026-02-28'}}]).includes('31/01/2026 → 28/02/2026')"));
console.log('Verified first fee editor shifts only pending fees, leaves setup dates untouched, rejects invalid dates and shows audit values; unified implementation keeps customer installments separate.');
run("var negotiated=buildSale({company:'quantis',client:'Condição de teste',date:'2026-09-30',due:'2026-09-30',nextFeeDue:'2026-11-10',billingDay:10,items:[{product:'demo',value:599,setup:790,parts:1,seller:'admin',setupWaived:true,feePaidAt:'2026-09-30'}]});");assert.equal(run('negotiated.contracts[0].loyaltyMonths'),12);assert.equal(run('negotiated.invoices[0].paidAt'),'2026-09-30');assert.equal(run('negotiated.invoices[1].due'),'2026-11-10');assert.equal(run('negotiated.invoices[2].due'),'2026-12-10');assert(!run("negotiated.invoices.some(i=>i.kind==='setup')"));
console.log('Verified negotiated upfront fee, free gap before next fee, fixed monthly billing day and setup waiver with loyalty snapshot.');
assert.equal(run("compactDate('2026-09-30')"),'30/09/2026');assert.equal(run("compactDate('2026-02-30')"),'Data inválida');assert.equal(run("compactDate(null)"),'—');assert(run('renderInvoices().includes("Recebido em 20/02/2026")'));assert(!run('renderInvoices().includes("Recebido em 2026-")'));assert(!run('commissionDates(ledger()[0]).includes("2026-")'));console.log('Verified Brazilian dates in receivables, receipt badges, commission details and contract history while preserving ISO storage dates.');

run("var pendingRow={paidAt:null,manual:false,released:false,invoice:{paidAt:null,due:'2000-01-01'}}");assert.equal(run('commissionStatusLabel(pendingRow)'), 'Em processamento');assert.equal(run('commissionAwaitingClient(pendingRow)'),true);assert.equal(run("commissionStatusLabel({...pendingRow,invoice:{paidAt:null,due:'2099-01-01'}})"),'Prevista');assert.equal(run("commissionStatusLabel({...pendingRow,paidAt:'2026-01-02'})"),'Paga');run("commissionMonth=commissionPerson=commissionStatus=commissionContract=commissionType='all';commissionQuery='';commissionDateBasis='received'");assert.equal(run('matchesCommissionFilters({...pendingRow,contract:created.contracts[0],person:currentUser})'),true);console.log('Verified overdue unpaid customer processing status, future forecasts, paid precedence and all-month visibility without a receipt date.');

run(`{
  const original = state;
  try {
    state = structuredClone(original);
    const contract = structuredClone(created.contracts[0]);
    Object.assign(contract, {start:'2026-01-01',firstDue:'2026-01-15',nextFeeDue:'2026-02-15',billingDay:15,cancellation:null});
    state.contracts = [contract];
    state.commissionPayments = {};
    state.commissionEdits = {};
    state.commissionPaymentDetails = {};
    state.extraCommissions = [];
    state.invoices = [
      {id:'march',kind:'fee',fee:3,due:'2026-03-15',amount:100},
      {id:'april',kind:'fee',fee:4,due:'2026-04-15',amount:110},
      {id:'may',kind:'fee',fee:5,due:'2026-05-15',amount:120,paidAt:'2026-05-15'},
      {id:'june',kind:'fee',fee:6,due:'2026-06-15',amount:130,archived:true},
      {id:'setup',kind:'setup',part:1,due:'2026-04-15',amount:80}
    ].map(row => ({...row,contractId:contract.id,company:contract.company}));
    updateInvoice('march',105,'2026-03-30');
    if (state.invoices[1].due !== '2026-04-15') throw Error('Single edit changed another installment.');
    if (updateInvoice('march',106,'2026-03-31',true) !== 1) throw Error('Unexpected number of shifted installments.');
    const expected = ['2026-03-31','2026-04-30','2026-05-15','2026-06-15','2026-04-15'];
    if (state.invoices.some((row,index) => row.due !== expected[index])) throw Error('Shift changed a protected or unrelated installment.');
    if (state.invoices[1].amount !== 110 || state.invoices[1].history[0].due !== '2026-04-15') throw Error('Shift changed amount or omitted audit history.');
  } finally {state = original;}
}`);
console.log('Verified single and recurring invoice due-date edits, month-end handling, protected installments and history.');
