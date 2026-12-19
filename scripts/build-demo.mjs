// Gera demo/dist/index.html: um único arquivo com as telas reais + banco simulado.
import { build } from 'esbuild';
import fs from 'fs';
import path from 'path';

const raiz = path.resolve(import.meta.dirname, '..');
const logo = 'data:image/png;base64,' + fs.readFileSync(path.join(raiz, 'public/marca/grupo-arizona-horizontal.png')).toString('base64');
const icone = 'data:image/png;base64,' + fs.readFileSync(path.join(raiz, 'public/icon-192.png')).toString('base64');

const r = await build({
  entryPoints: [path.join(raiz, 'demo/entry.tsx')],
  bundle: true, write: false, format: 'iife', target: 'es2020', jsx: 'automatic', minify: false,
  define: { 'process.env.NODE_ENV': '"production"', __LOGO__: JSON.stringify(logo) },
  alias: { '@': path.join(raiz, 'src') },
  loader: { '.tsx': 'tsx', '.ts': 'ts' },
  logLevel: 'warning',
});
const js = r.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');
const css = fs.readFileSync(path.join(raiz, 'src/app/globals.css'), 'utf8') + '\n' + fs.readFileSync(path.join(raiz, 'demo/demo.css'), 'utf8');

const html = `<!DOCTYPE html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<title>Controle de Combustível · Grupo Arizona (protótipo)</title>
<meta name="claude:search" content="Protótipo navegável de um aplicativo web de controle de abastecimento da frota. No celular, o motorista entra com parte do CPF, confirma o veículo, digita KM e valor, confirma o posto pelo GPS e tira a foto da bomba. Ao lado, a tela do conferente mostra a foto, os alertas automáticos e o botão de aprovação, além da consulta de multas e dos cadastros. Visual claro com azul e cinza.">
<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, viewport-fit=cover">
<link rel="icon" href="${icone}">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Cabin:wght@400;600;700&display=swap" rel="stylesheet">
<style>
${css}
</style>
</head>
<body>
<div id="raiz"><p style="padding:40px;text-align:center;font-family:sans-serif;color:#5b6470">Abrindo o protótipo…</p></div>
<script>
${js}
</script>
</body>
</html>`;
fs.mkdirSync(path.join(raiz, 'demo/dist'), { recursive: true });
fs.writeFileSync(path.join(raiz, 'demo/dist/index.html'), html);
console.log('demo/dist/index.html', (html.length / 1024).toFixed(0) + ' KB');
