// Start: node scripts/prehomologation-server.cjs
// This server MUST stay local. Uses current business controllers with an in-memory
// database emulator and fictitious credentials; never connects to Supabase.
const http=require('node:http'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const {stripTypeScriptTypes}=require('node:module'),{webcrypto,createHash}=require('node:crypto');
const {createPreviewDb}=require('./prehomologation-db.cjs');
const root=path.resolve(__dirname,'..'),dist=path.join(root,'dist');
const port=Number(process.env.COMISSIONS_PREVIEW_PORT||8001);
if(!Number.isInteger(port)||port<1024||port>65535)throw Error('Porta local inválida');
const origin=`http://127.0.0.1:${port}`;
const preview=createPreviewDb(origin);
function controller(files,env={}){let handle;const context=vm.createContext({console,crypto:webcrypto,structuredClone,TextEncoder,TextDecoder,atob,Uint8Array,ArrayBuffer,URL,Request,Response,Headers,Date,Intl,Math,setTimeout,clearTimeout,createClient:()=>preview.db,Deno:{env:{get:k=>k==='COMISSIONS_SITE_URL'?origin+'/':env[k]},serve:fn=>{handle=fn;}}});
  for(const name of files){let code=fs.readFileSync(path.join(root,'backend',name),'utf8');if(name.endsWith('.ts'))code=stripTypeScriptTypes(code);code=code.replace(/^import .*;\r?\n/gm,'').replace(/^export /gm,'');vm.runInContext(code,context,{filename:name});}
  if(!handle)throw Error('Controlador indisponível');return handle;
}
const main=controller(['commission-schedule.js','contract-terms.js','domain.ts','portal.ts','draft-save.ts','invite-accept.ts','settings.ts','admin.ts','teams.ts','demonstrations.ts','tenant-db.ts','index.ts']);
const proposals=controller(['commission-schedule.js','contract-terms.js','domain.ts','teams.ts','proposal-model.js','proposals.ts','tenant-db.ts','proposals-entry.ts']);
const crmSecret='local-preview-fictitious-crm-only-2026';
const crm=controller(['tenant-db.ts','crm-connection.ts','demonstrations.ts','crm-webhook-entry.ts'],{DATACRAZY_CONNECTIONS_JSON:JSON.stringify([{tenantId:'10000000-0000-4000-8000-000000000001',companyId:'demo-company',active:true,secretHash:createHash('sha256').update(crmSecret).digest('hex')}])});
const mimetypes={'.html':'text/html; charset=utf-8','.js':'application/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.png':'image/png','.jpg':'image/jpeg','.svg':'image/svg+xml','.woff2':'font/woff2','.ico':'image/x-icon'};
const csp="default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; connect-src 'self'; img-src 'self' data: blob:; font-src 'self' data:; frame-src 'self' blob: data:; frame-ancestors 'none'; form-action 'self'; base-uri 'self'; object-src 'none'";
async function readBytes(req,max){const chunks=[];let size=0;for await(const b of req){size+=b.length;if(size>max)throw Error('Pedido muito grande');chunks.push(b);}return Buffer.concat(chunks);}
async function body(req,limit=1024*1024){return (await readBytes(req,limit)).toString('utf8');}
const json=(res,status,data)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8'});res.end(JSON.stringify(data));};
const server=http.createServer(async(req,res)=>{
  res.setHeader('Cache-Control','no-store');res.setHeader('Content-Security-Policy',csp);res.setHeader('X-Content-Type-Options','nosniff');
  try{
    const url=new URL(req.url,origin);
    if(req.headers.host!==`127.0.0.1:${port}`&&req.headers.host!==`localhost:${port}`)return json(res,403,{error:'Acesso exclusivamente local.'});
    if(req.headers.origin&&req.headers.origin!==origin)return json(res,403,{error:'Origem não autorizada.'});
    if(/^\/preview-files\/[0-9a-f-]{36}$/.test(url.pathname)){const token=url.pathname.split('/').pop();if(req.method==='PUT')return preview.writeFile(token,await readBytes(req,10*1024*1024),req.headers['content-type']||'application/octet-stream')?json(res,200,{ok:true}):json(res,403,{error:'Envio não autorizado.'});if(req.method==='GET'){const f=preview.readFile(token);if(!f)return json(res,404,{error:'Arquivo indisponível.'});res.writeHead(200,{'Content-Type':f.type});return res.end(f.bytes);}}
    if(url.pathname==='/runtime-config.js'&&req.method==='GET'){res.writeHead(200,{'Content-Type':mimetypes['.js']});return res.end('globalThis.COMISSIONS_CONFIG=Object.freeze('+JSON.stringify({environment:'prehomologation-local',supabaseUrl:origin,publishableKey:'local-fictitious-only'})+');');}
    if(url.pathname==='/auth/v1/token'&&req.method==='POST'){const input=JSON.parse(await body(req));const result=url.searchParams.get('grant_type')==='refresh_token'?preview.refresh(input.refresh_token):preview.login(input.email,input.password);return json(res,result?200:401,result||{message:'Use exclusivamente uma conta fictícia da pré-homologação.'});}
    if(url.pathname==='/auth/v1/logout'&&req.method==='POST'){preview.logout(String(req.headers.authorization||'').replace(/^Bearer /,''));return json(res,200,{});}
    if(url.pathname==='/functions/v1/comissions-crm-webhook'&&req.method==='POST'){const raw=await body(req);const response=await crm(new Request(origin+url.pathname,{method:'POST',headers:req.headers,body:raw}));res.writeHead(response.status,{'Content-Type':'application/json; charset=utf-8'});return res.end(await response.text());}
    if(['/functions/v1/comissions-api','/functions/v1/proposals-api'].includes(url.pathname)&&req.method==='POST'){
      const raw=await body(req,url.pathname.endsWith('/proposals-api')?8*1024*1024:undefined),input=JSON.parse(raw);
      if(/^admin-|^invite|^accept$|^photo-|^password/.test(String(input.action||'')))return json(res,400,{error:'Fluxo de administração, autenticação real e fotos não simulado.'});
      const handler=url.pathname.endsWith('/proposals-api')?proposals:main;
      const response=await handler(new Request(origin+url.pathname,{method:'POST',headers:req.headers,body:raw}));
      res.writeHead(response.status,{'Content-Type':'application/json; charset=utf-8'});return res.end(await response.text());
    }
    if(req.method!=='GET')return json(res,405,{error:'Método indisponível.'});
    const name=url.pathname==='/'?'index.html':url.pathname.slice(1);
    if(name==='admin.html'||name==='admin.js'||!(/^[A-Za-z0-9_-]+\.(html|js|css)$/.test(name)||/^assets\/[A-Za-z0-9_.\/-]+$/.test(name)))return json(res,404,{error:'Arquivo indisponível.'});
    const file=path.resolve(dist,name);if(!file.startsWith(dist+path.sep)||!fs.existsSync(file)||!fs.statSync(file).isFile())return json(res,404,{error:'Arquivo não encontrado.'});
    if(name==='index.html'){let html=fs.readFileSync(file,'utf8');const banner='<div id="previewWarning" style="position:fixed;bottom:10px;right:12px;z-index:100000;background:#713f12;color:#fff;padding:10px 13px;border-radius:9px;font:12px system-ui;max-width:min(330px,90vw);box-shadow:0 2px 8px #0003"><strong>PRÉ-HOMOLOGAÇÃO LOCAL · DADOS FICTÍCIOS</strong><br>admin@preview.test · Preview2026!<br>Nenhuma conexão com Supabase. Dados reiniciados ao parar o servidor.</div>';html=html.replace('</body>',banner+'</body>');res.writeHead(200,{'Content-Type':mimetypes['.html']});return res.end(html);}
    res.writeHead(200,{'Content-Type':mimetypes[path.extname(file)]||'application/octet-stream'});fs.createReadStream(file).pipe(res);
  }catch(error){json(res,400,{error:error.message||'Erro de pré-homologação'});}
});
server.listen(port,'127.0.0.1',()=>console.log(`Pré-homologação local: ${origin}/ — dados fictícios e temporários.`));
