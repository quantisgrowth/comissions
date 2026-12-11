// Insert the example into the currently running local preview without restart.
const {exampleProposal}=require('./prehomologation-proposal-example.cjs');
const base='http://127.0.0.1:8001',company='demo-company';
(async()=>{
  const config=await(await fetch(base+'/runtime-config.js')).text();
  if(!config.includes('"environment":"prehomologation-local"')||!config.includes('"supabaseUrl":"'+base+'"'))throw Error('Ambiente local não confirmado.');
  const login=await fetch(base+'/auth/v1/token?grant_type=password',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email:'admin@preview.test',password:'Preview2026!'})});
  const session=await login.json();if(!login.ok)throw Error(session.message||'Login de teste indisponível.');
  const headers={Authorization:'Bearer '+session.access_token,'Content-Type':'application/json'};
  const api=async body=>{const r=await fetch(base+'/functions/v1/proposals-api',{method:'POST',headers,body:JSON.stringify(body)}),data=await r.json();if(!r.ok)throw Error(data.error);return data;};
  try{const list=await api({action:'list',company}),example=exampleProposal(list.catalog);const previous=list.proposals.find(x=>x.data.title===example.title&&x.data.client===example.client);if(previous){console.log('Exemplo já existe:',previous.id);return;}const result=await api({action:'save',company,data:example});if(!result.record?.id)throw Error('A proposta não foi confirmada.');console.log('Exemplo criado:',result.record.id,'condições:',result.record.data.options.length);}finally{await fetch(base+'/auth/v1/logout',{method:'POST',headers});}
})().catch(e=>{console.error(e.message);process.exitCode=1});
