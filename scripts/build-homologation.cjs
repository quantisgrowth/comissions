// Build an isolated static artifact. The only browser credential is public.
// Usage: COMISSIONS_HOMOLOGATION_PUBLISHABLE_KEY=... node scripts/build-homologation.cjs /new/empty/folder
const fs=require('node:fs'),path=require('node:path');
const project='xcrmszvoqhqgbbdfsbqv';
const key=process.env.COMISSIONS_HOMOLOGATION_PUBLISHABLE_KEY;
const target=process.argv[2];
if(!target||!key||!/^sb_publishable_[a-zA-Z0-9_-]+$/.test(key))throw Error('Informe o diretório de saída e a chave publicável exclusiva da homologação.');
const source=path.resolve(__dirname,'../dist'),destination=path.resolve(target);
if(fs.readFileSync(path.join(source,'runtime-config.js'),'utf8').includes(key))throw Error('A chave publicável de produção não pode ser usada na homologação.');
if(destination===source||destination.startsWith(source+path.sep)||source.startsWith(destination+path.sep))throw Error('Escolha um diretório isolado, fora do dist.');
if(fs.existsSync(destination)&&(!fs.statSync(destination).isDirectory()||fs.readdirSync(destination).length))throw Error('O diretório de saída precisa estar vazio.');
fs.mkdirSync(destination,{recursive:true});
// Copy public assets only. Never copy server files, backups, or secret stores.
fs.cpSync(source,destination,{recursive:true,filter:p=>path.basename(p)!=='runtime-config.js'});
const cfg={environment:'homologation',supabaseUrl:`https://${project}.supabase.co`,publishableKey:key};
fs.writeFileSync(path.join(destination,'runtime-config.js'),'globalThis.COMISSIONS_CONFIG=Object.freeze('+JSON.stringify(cfg)+');\n',{flag:'wx'});
console.log('Artefato de homologação pronto:',destination);
