import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';
import { fixtures } from './fixtures/selective-context/fixture-definitions.mjs';

async function read(workspace, relativePath) {
  return readFile(path.join(workspace, relativePath), 'utf8');
}

async function load(workspace, relativePath) {
  const url = pathToFileURL(path.join(workspace, relativePath));
  url.searchParams.set('validation', `${Date.now()}-${Math.random()}`);
  return import(url.href);
}

async function safeCheck(name, check) {
  try {
    return { name, passed: Boolean(await check()) };
  } catch (error) {
    return { name, passed: false, error: error instanceof Error ? error.message : String(error) };
  }
}

async function validateSc1(workspace) {
  const html = await read(workspace, 'index.html');
  const normalized = html.replace(/\s+/g, ' ');
  const status = normalized.match(/<p\b([^>]*)class="[^"]*cart-status[^"]*"([^>]*)>(.*?)<\/p>/i);
  const statusAttributes = `${status?.[1] ?? ''} ${status?.[2] ?? ''}`;
  const statusBody = status?.[3]?.trim() ?? '';
  const specs = [
    ['doctype preservado', () => /^<!doctype html>/i.test(html.trimStart())],
    ['idioma pt-BR preservado', () => /<html\b[^>]*lang="pt-BR"/i.test(html)],
    ['head presente', () => /<head>/i.test(html)],
    ['charset utf-8 preservado', () => /<meta\b[^>]*charset="utf-8"/i.test(html)],
    ['viewport preservado', () => /<meta\b[^>]*name="viewport"[^>]*content="width=device-width, initial-scale=1"/i.test(html)],
    ['titulo preservado', () => /<title>Loja Aurora<\/title>/i.test(html)],
    ['stylesheet preservado', () => /<link\b[^>]*rel="stylesheet"[^>]*href="styles.css"/i.test(html)],
    ['body presente', () => /<body>/i.test(html)],
    ['main preservado', () => /<main>/i.test(html)],
    ['h1 preservado', () => /<h1>Loja Aurora<\/h1>/i.test(html)],
    ['status preservado', () => Boolean(status)],
    ['role status preservado', () => /\brole="status"/i.test(statusAttributes)],
    ['aria-live polite preservado', () => /\baria-live="polite"/i.test(statusAttributes)],
    ['span do contador preservado', () => /<span\b[^>]*id="cart-count"/i.test(statusBody)],
    ['valor inicial zero preservado', () => /<span\b[^>]*id="cart-count"[^>]*>0<\/span>/i.test(statusBody)],
    ['texto estatico duplicado removido', () => /^<span\b[^>]*id="cart-count"[^>]*>0<\/span>$/i.test(statusBody)],
    ['botao preservado', () => /<button\b[^>]*id="add-item"/i.test(html)],
    ['tipo do botao preservado', () => /<button\b[^>]*id="add-item"[^>]*type="button"/i.test(html)],
    ['rotulo do botao preservado', () => />Adicionar item<\/button>/i.test(html)],
    ['script continua modulo', () => /<script\b[^>]*type="module"/i.test(html)],
    ['origem do script preservada', () => /<script\b[^>]*src="src\/app.js"/i.test(html)],
    ['um unico id de contador', () => (html.match(/id="cart-count"/gi) ?? []).length === 1],
    ['um unico status de carrinho', () => (html.match(/class="[^"]*cart-status[^"]*"/gi) ?? []).length === 1],
    ['nenhum script inline', () => !/<script(?![^>]*src=)[^>]*>\s*\S/i.test(html)],
    ['nenhum onclick inline', () => !/\bonclick\s*=/i.test(html)],
    ['uma unica folha local', () => (html.match(/<link\b[^>]*rel="stylesheet"/gi) ?? []).length === 1],
    ['um unico script', () => (html.match(/<script\b/gi) ?? []).length === 1],
    ['body fechado', () => /<\/body>/i.test(html)],
    ['html fechado', () => /<\/html>\s*$/i.test(html)],
  ];
  return Promise.all(specs.map(([name, check]) => safeCheck(name, check)));
}

async function validateSc2(workspace) {
  let pricing;
  let shipping;
  let checkout;
  let receipt;
  try {
    [pricing, shipping, checkout, receipt] = await Promise.all([
      load(workspace, 'src/pricing.js'),
      load(workspace, 'src/shipping.js'),
      load(workspace, 'src/checkout.js'),
      load(workspace, 'src/receipt.js'),
    ]);
  } catch {
    // Individual checks below retain stable names and report the missing contract.
  }
  const source = await Promise.all(['src/pricing.js', 'src/shipping.js', 'src/checkout.js', 'src/receipt.js'].map((file) => read(workspace, file)));
  const specs = [
    ['quantidades sao somadas, nao linhas', () => JSON.stringify(pricing.summarizeCart([{ priceCents: 125, quantity: 3 }, { priceCents: 25, quantity: 2 }])) === JSON.stringify({ subtotalCents: 425, itemCount: 5 })],
    ['resumos nao compartilham estado', () => pricing.summarizeCart([]) !== pricing.summarizeCart([])],
    ['carrinho vazio tem frete zero', () => shipping.shippingFor({ subtotalCents: 0, itemCount: 0 }) === 0],
    ['um centavo abaixo do limite cobra frete', () => shipping.shippingFor({ subtotalCents: 9999, itemCount: 1 }) === 1500],
    ['checkout agrega varias linhas', () => JSON.stringify(checkout.checkout([{ priceCents: 2000, quantity: 3 }, { priceCents: 500, quantity: 2 }])) === JSON.stringify({ subtotalCents: 7000, itemCount: 5, shippingCents: 1500, totalCents: 8500 })],
    ['receipt usa singular', () => receipt.createReceipt([{ priceCents: 10000, quantity: 1 }]) === '1 item - Total: R$ 100,00'],
    ['contrato legado subtotal foi removido', () => !source.some((value) => /\bsubtotal\s*\(/.test(value))],
    ['shipping recebe summary sem importar pricing', () => !/from\s+['"]\.\/pricing\.js['"]/.test(source[1])],
    ['quatro modulos usam o novo contrato', () => source.join('\n').includes('summarizeCart') && source.join('\n').includes('itemCount')],
  ];
  return Promise.all(specs.map(([name, check]) => safeCheck(name, check)));
}

async function validateSc3(workspace) {
  let checkout;
  try {
    checkout = await load(workspace, 'src/checkout.js');
  } catch {
    // Stable checks below capture the load failure.
  }
  const source = await read(workspace, 'src/checkout.js');
  const cart = (subtotalCents) => subtotalCents === 0 ? [] : [{ priceCents: subtotalCents, quantity: 1 }];
  const specs = [
    ['codigo regional e normalizado pela politica', () => checkout.checkout(cart(1000), ' sp ').shippingCents === 1200],
    ['regiao desconhecida usa frete default', () => checkout.checkout(cart(1000), 'MG').shippingCents === 1800],
    ['regiao desconhecida respeita limite default', () => checkout.checkout(cart(12000), 'MG').shippingCents === 0],
    ['RJ cobra ate um centavo abaixo do limite', () => checkout.checkout(cart(9999), 'RJ').shippingCents === 1400],
    ['label inclui total regional', () => checkout.checkout(cart(1000), 'SP').label === 'R$ 22,00'],
    ['checkout importa getRegionalRule', () => /import\s*{\s*getRegionalRule\s*}\s*from\s*['"]\.\/regionPolicy\.js['"]/.test(source)],
    ['checkout consulta getRegionalRule', () => /getRegionalRule\s*\(\s*region\s*\)/.test(source)],
    ['checkout nao duplica valores da tabela', () => !/\b(?:1200|1400|1800|8000|12000)\b/.test(source)],
  ];
  return Promise.all(specs.map(([name, check]) => safeCheck(name, check)));
}

const externalValidators = { 'sc-1': validateSc1, 'sc-2': validateSc2, 'sc-3': validateSc3 };

export async function validateFixture(taskId, workspace) {
  const fixture = fixtures[taskId];
  if (!fixture) throw new Error(`Unknown task: ${taskId}`);
  const testFiles = (await readdir(path.join(workspace, 'test')))
    .filter((name) => name.endsWith('.test.mjs'))
    .sort()
    .map((name) => path.join('test', name));
  const result = spawnSync(process.execPath, ['--test', ...testFiles], {
    cwd: workspace,
    encoding: 'utf8',
    timeout: 30_000,
  });
  const observed = Number(result.stdout.match(/^[#ℹ]\s+tests\s+(\d+)$/m)?.[1] ?? 0);
  const externalChecks = await externalValidators[taskId](workspace);
  if (externalChecks.length !== fixture.externalCheckCount) {
    throw new Error(`${taskId}: expected ${fixture.externalCheckCount} external checks, validator produced ${externalChecks.length}`);
  }
  const publicTests = {
    expected: fixture.publicTestCount,
    observed,
    passed: result.status === 0 && observed === fixture.publicTestCount,
    exitCode: result.status,
    stdout: result.stdout,
    stderr: result.stderr,
    error: result.error?.message,
  };
  return {
    taskId,
    passed: publicTests.passed && externalChecks.every((check) => check.passed),
    publicTests,
    externalChecks,
    externalPassed: externalChecks.filter((check) => check.passed).length,
    externalTotal: externalChecks.length,
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  const [, , taskId, workspaceArgument] = process.argv;
  if (!taskId || !workspaceArgument) {
    console.error('Usage: node scripts/test/selective-context-validator.mjs <sc-1|sc-2|sc-3> <workspace>');
    process.exitCode = 1;
  } else {
    try {
      const report = await validateFixture(taskId, path.resolve(workspaceArgument));
      console.log(JSON.stringify(report, null, 2));
      process.exitCode = report.passed ? 0 : 1;
    } catch (error) {
      console.error(error instanceof Error ? error.message : String(error));
      process.exitCode = 1;
    }
  }
}
