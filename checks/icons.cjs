const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const ctx={};vm.createContext(ctx);vm.runInContext(fs.readFileSync('dist/icons.js','utf8'),ctx);
const lib=ctx.ComissionsIcons;
assert(lib.catalog.length>=40);
assert.equal(new Set(lib.catalog.map(i=>i.id)).size,lib.catalog.length);
for(const i of lib.catalog){const svg=lib.svg(i.id,24);assert(svg.includes('viewBox="0 0 24 24"'));assert(svg.includes('stroke="currentColor"'));assert(svg.includes('aria-hidden="true"'));assert(svg.endsWith('</svg>'));}
for(const name of ['Visão geral','Demonstrações','Empresas','Contratos','Recebíveis','Comissões','Produtos e regras','Metas','Automações','Propostas','Usuários e acessos'])assert(lib.catalog.some(i=>i.id===lib.module(name)));
assert.equal(lib.svg('nonexistent'),lib.svg('info'));
assert(fs.readFileSync('dist/index.html','utf8').indexOf('src="icons.js')<fs.readFileSync('dist/index.html','utf8').indexOf('src="app.js'));
console.log('Verified '+lib.catalog.length+' vector icons, module mappings and loading order.');
