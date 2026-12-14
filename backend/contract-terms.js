// Pure contract rules shared with the browser. Dates are ISO calendar dates.
export function termsDate(value){return typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value)&&!isNaN(Date.parse(value))&&new Date(value+'T00:00:00Z').toISOString().slice(0,10)===value;}
export function termsMonth(date,n,day){if(!termsDate(date))throw Error('Data inválida.');const [y,m,d]=date.split('-').map(Number),v=new Date(Date.UTC(y,m-1+n,1)),last=new Date(Date.UTC(v.getUTCFullYear(),v.getUTCMonth()+1,0)).getUTCDate();v.setUTCDate(Math.min(day||d,last));return v.toISOString().slice(0,10);}
export function termsDays(date,n){if(!termsDate(date))throw Error('Data inválida.');const v=new Date(date+'T00:00:00Z');v.setUTCDate(v.getUTCDate()+n);return v.toISOString().slice(0,10);}
export function contractPolicy(value={}){const p={noticeDays:30,loyaltyMonths:0,waivedSetupLoyaltyMonths:12,penaltyPercent:null,...value};if(p.noticeDays!==30||![p.loyaltyMonths,p.waivedSetupLoyaltyMonths].every(n=>Number.isInteger(n)&&n>=0&&n<=120)||p.penaltyPercent!==null&&(typeof p.penaltyPercent!=='number'||!Number.isFinite(p.penaltyPercent)||p.penaltyPercent<0||p.penaltyPercent>100))throw Error('Revise a fidelidade e o percentual da multa.');return p;}
export function feeDueDate(c,fee){const first=c.firstDue||c.start;if(fee===1)return first;const next=c.nextFeeDue||termsMonth(first,1);return termsMonth(next,fee-2,c.billingDay||Number((c.nextFeeDue?next:first).slice(-2)));}
export function contractSnapshot(product,waived=false){const policy=contractPolicy(product.contractPolicy);return {contractPolicy:policy,setupWaived:!!waived,loyaltyMonths:waived?policy.waivedSetupLoyaltyMonths:policy.loyaltyMonths};}
export function cancellationQuote(c,invoices,noticeDate,endDate,negotiated){if(!termsDate(noticeDate)||noticeDate<c.start)throw Error('O aviso deve ser igual ou posterior à ativação.');const minimumEnd=termsDays(noticeDate,30),effectiveEnd=endDate||minimumEnd;if(!termsDate(effectiveEnd)||effectiveEnd<minimumEnd)throw Error('O encerramento deve respeitar 30 dias de aviso prévio.');if(effectiveEnd>termsMonth(noticeDate,24))throw Error('Use uma data de encerramento dentro dos próximos 24 meses.');const policy=contractPolicy(c.contractPolicy),loyalty=c.loyaltyMonths??0,loyaltyEnd=termsMonth(c.start,loyalty),round=n=>Math.round((n+Number.EPSILON)*100)/100,days=(a,b)=>(Date.parse(b+'T00:00:00Z')-Date.parse(a+'T00:00:00Z'))/86400000,existing=invoices.filter(i=>i.contractId===c.id),lines=[];let feeBalance=0,setupBalance=0,remainingFees=0,penaltyBase=0;for(let fee=1;fee<=1800;fee++){if(c.billingMode==='once'&&fee>1||c.billingMode==='fixed'&&fee>(c.billingMonths||1))break;const due=feeDueDate(c,fee),next=feeDueDate(c,fee+1),cycleStart=fee===1?c.start:due;if(due>=effectiveEnd&&due>=loyaltyEnd)break;const invoice=existing.find(i=>i.kind==='fee'&&i.fee===fee),amount=invoice?.amount??c.monthly;if(invoice?.archived&&!invoice.cancelledByNotice)continue;if(due<effectiveEnd&&!invoice?.paidAt){const fraction=c.billingMode==='once'?1:Math.min(1,Math.max(0,days(cycleStart,effectiveEnd)/Math.max(1,days(cycleStart,next)))),value=round(amount*fraction);if(value>0){feeBalance+=value;lines.push({kind:'fee',fee,due,amount:value,proportional:fraction<1});}}if(loyalty>0&&due>=effectiveEnd&&due<loyaltyEnd&&!invoice?.paidAt){remainingFees++;penaltyBase+=amount;}}
if(!c.setupWaived)for(const i of existing.filter(i=>i.kind==='setup'&&(!i.archived||i.cancelledByNotice)&&!i.paidAt&&i.due<=effectiveEnd)){setupBalance+=i.amount;lines.push({kind:'setup',part:i.part,due:i.due,amount:i.amount});}const penalty=remainingFees>0?(policy.penaltyPercent===null?null:round(penaltyBase*policy.penaltyPercent/100)):0;const quote={noticeDate,minimumEnd,effectiveEnd,loyaltyEnd:loyalty?loyaltyEnd:null,remainingFees,penaltyBase:round(penaltyBase),penaltyPercent:policy.penaltyPercent,feeBalance:round(feeBalance),setupBalance:round(setupBalance),penalty,total:penalty===null?null:round(feeBalance+setupBalance+penalty),lines};
  if (negotiated === undefined) return quote;
  if (!negotiated || typeof negotiated !== 'object' || Array.isArray(negotiated)) throw Error('Revise os valores negociados.');
  const values = {};
  for (const key of ['balance', 'penalty']) {
    const value = negotiated[key];
    if (value === undefined) continue;
    if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 999999999.99 || round(value) !== value) {
      throw Error('Informe valores negociados válidos, com até duas casas decimais.');
    }
    values[key] = value;
  }
  if (!Object.keys(values).length) return quote;
  const balance = values.balance ?? round(quote.feeBalance + quote.setupBalance);
  const agreedPenalty = values.penalty ?? quote.penalty;
  return {...quote, estimatedTotal:quote.total, negotiated:values, agreedBalance:balance,
    agreedPenalty, total:agreedPenalty === null ? null : round(balance + agreedPenalty)};
}

// In Quantis Lift, NF can be sold alone or included in a single plan's implementation.
export function quantisInvoiceBundle(items, getProduct) {
  const products = items.map(item => getProduct(item.product));
  const plans = products.flatMap((p, index) => p?.company === 'quantis' && p.catalogKind !== 'module' ? [index] : []);
  if (plans.length !== 1) return null;
  const modules = products.flatMap((p, index) => {
    const name = p?.name?.trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    return p?.company === 'quantis' && p.catalogKind === 'module' && /^(?:nf(?:s-e|e|-e)?|nota fiscal(?: eletronica)?)$/.test(name) ? [index] : [];
  });
  return modules.length ? {plan:plans[0], modules} : null;
}

export function applyQuantisInvoiceBundle(items, getProduct) {
  const bundle = quantisInvoiceBundle(items, getProduct);
  return bundle ? items.map((item,index) => bundle.modules.includes(index)
    ? {...item,setup:0,parts:1,setupWaived:false,setupPaidAt:''} : item) : items;
}

export function linkQuantisInvoiceBundle(contracts, bundle) {
  if (!bundle) return;
  for (const index of bundle.modules) contracts[index].parentContractId = contracts[bundle.plan].id;
}

export const invoiceWaiverReasons=Object.freeze({
 discount:'Desconto comercial',
 churn:'Churn / cancelamento',
 agreement:'Acordo com o cliente',
 courtesy:'Cortesia comercial',
 billingCorrection:'Correção de cobrança',
 other:'Outro'
});
