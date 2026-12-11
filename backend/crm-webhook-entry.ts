import {createClient} from 'npm:@supabase/supabase-js@2.118.0';
import {resolveCrmConnection} from './crm-connection.ts';
import {handleCrmWebhook} from './demonstrations.ts';

const rawDb=createClient(Deno.env.get('SUPABASE_URL')!,Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,{auth:{persistSession:false,autoRefreshToken:false}});

Deno.serve(async req=>{
  const reply=(data:any,status:number)=>new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store'}});
  if(req.method!=='POST')return reply({error:'Método inválido.'},405);
  try {
    const connection=await resolveCrmConnection(rawDb,Deno.env.get('DATACRAZY_CONNECTIONS_JSON'),req.headers.get('x-webhook-secret'));
    if(!connection)return reply({error:'Integração não autorizada.'},401);
    if(Number(req.headers.get('content-length')||0)>65536)return reply({error:'Evento muito grande.'},413);
    const reader=req.body?.getReader();
    if(!reader)return reply({error:'Evento ausente.'},400);
    let size=0,text='';const decoder=new TextDecoder();
    try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>65536){await reader.cancel();return reply({error:'Evento muito grande.'},413);}text+=decoder.decode(value,{stream:true});}text+=decoder.decode();}finally{reader.releaseLock();}
    let payload:any;try{payload=JSON.parse(text);}catch{return reply({error:'JSON inválido.'},400);}
    const result=await handleCrmWebhook(connection.db,payload,connection);
    return reply(result,result.status||(result.ok?200:400));
  } catch { return reply({error:'Não foi possível processar o evento.'},500); }
});
