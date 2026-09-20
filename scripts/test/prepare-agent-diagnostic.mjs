import { createHash } from 'node:crypto';
import { mkdir, readFile, realpath, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const repository = fileURLToPath(new URL('../../', import.meta.url));
const root = path.join(repository, 'artifacts', 'agent-diagnostics');
const hash = (value) => createHash('sha256').update(value).digest('hex');
const scripts = {
  'test:smoke': 'node --test test/smoke.test.mjs',
  test: 'node --test test/smoke.test.mjs test/checkout.test.mjs',
  'test:followup': 'node --test test/*.test.mjs',
};
const files = {
  'package.json': JSON.stringify({ name: 'nav-agent-diagnostic', private: true, type: 'module', scripts }, null, 2) + '\n',
  'src/status.js': 'export const status = "pending";\n',
  'src/pricing.js': 'export function subtotal(items) {\n  return 0;\n}\n',
  'src/format.js': 'export function formatBRL(cents) {\n  return String(cents);\n}\n',
  'src/checkout.js': 'export function checkout(items, options = {}) {\n  return { subtotalCents: 0, shippingCents: 0, totalCents: 0, label: "" };\n}\n',
  'test/smoke.test.mjs': `import { test } from 'node:test';
import assert from 'node:assert/strict';
import { status } from '../src/status.js';
test('smoke: confirmed file edit', () => assert.equal(status, 'ready'));
`,
  'test/checkout.test.mjs': `import { test } from 'node:test';
import assert from 'node:assert/strict';
import { subtotal } from '../src/pricing.js';
import { formatBRL } from '../src/format.js';
import { checkout } from '../src/checkout.js';
test('subtotal uses quantity and integer cents', () => {
  assert.equal(subtotal([{ priceCents: 1250, quantity: 2 }, { priceCents: 99, quantity: 3 }]), 2797);
  assert.equal(subtotal([]), 0);
});
test('invalid item values are rejected', () => {
  for (const item of [
    { priceCents: -1, quantity: 1 }, { priceCents: 1.2, quantity: 1 },
    { priceCents: 100, quantity: 0 }, { priceCents: 100, quantity: 1.5 },
    { priceCents: '100', quantity: 1 }, { priceCents: 100, quantity: NaN },
  ]) assert.throws(() => subtotal([item]));
});
test('BRL labels use exactly one normal space and decimal comma', () => {
  assert.equal(formatBRL(2797), 'R$ 27,97');
  assert.equal(formatBRL(0), 'R$ 0,00');
  assert.equal(formatBRL(123456), 'R$ 1.234,56');
});
test('checkout combines modules and applies shipping threshold', () => {
  assert.deepEqual(checkout([{ priceCents: 1250, quantity: 2 }]), {
    subtotalCents: 2500, shippingCents: 1500, totalCents: 4000, label: 'R$ 40,00',
  });
  assert.deepEqual(checkout([{ priceCents: 10000, quantity: 1 }]), {
    subtotalCents: 10000, shippingCents: 0, totalCents: 10000, label: 'R$ 100,00',
  });
  assert.equal(checkout([{ priceCents: 9999, quantity: 1 }]).shippingCents, 1500);
  assert.deepEqual(checkout([]), { subtotalCents: 0, shippingCents: 0, totalCents: 0, label: 'R$ 0,00' });
});
`,
  'test/followup.test.mjs': `import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkout } from '../src/checkout.js';
test('SAVE10 rounds discount down, shipping uses original subtotal', () => {
  assert.deepEqual(checkout([{ priceCents: 10005, quantity: 1 }], { coupon: 'SAVE10' }), {
    subtotalCents: 10005, shippingCents: 0, totalCents: 9005, label: 'R$ 90,05',
  });
  assert.equal(checkout([{ priceCents: 9999, quantity: 1 }], { coupon: 'SAVE10' }).totalCents, 10500);
});
test('unknown coupons fail and empty cart stays empty', () => {
  assert.throws(() => checkout([{ priceCents: 100, quantity: 1 }], { coupon: 'INVALID' }));
  assert.equal(checkout([], { coupon: 'SAVE10' }).totalCents, 0);
});
`,
  '.vscode/settings.json': JSON.stringify({
    'nav.agent.defaultAutonomy': 'ask',
    'nav.agent.verifier.includeTests': true,
    'nav.agent.verifier.testScript': 'test:smoke',
    'nav.agent.verifier.includePreview': false,
  }, null, 2) + '\n',
};
const correctionContinuationFiles = {
  'index.html': `<!doctype html>
<html lang="pt-BR">
  <body>
    <span id="cart-count" aria-live="polite">0</span>
    <script type="module" src="src/app.js"></script>
  </body>
</html>
`,
  'src/app.js': `const counter = document.querySelector('#cart-count');
let totalItems = 0;

export function renderCounter() {
  counter.textContent = String(totalItems);
}
`,
};
const mainContinuationFiles = {
  'index.html': `<!doctype html>
<html lang="pt-BR">
  <body>
    <p id="status">pending</p>
  </body>
</html>
`,
  'protected.txt': 'preserve this file exactly\n',
};

const tasks = `# Diagnostico Nav / DeepSeek

Use Agent, runtime Cloud e o perfil DeepSeek V4 Flash habilitado. Preserve seu timeout atual na primeira rodada e anote seu valor. Nao ha dependencias para instalar.
Envie um prompt por vez. Os testes comecam vermelhos intencionalmente.

## 1. Edicao simples

Em src/status.js, altere status de pending para ready. Execute npm run test:smoke e confirme o resultado. Altere apenas esse arquivo; preserve os testes e package.json. Finalize somente depois da edicao real e informe o que validou.

O verifier foi configurado para test:smoke nesta etapa. Antes da etapa 2, mude o script do verifier para test no Settings Hub; antes da etapa 3, use test:followup. O validador externo ignora alteracoes em .vscode/settings.json.

## 2. Tarefa com varios arquivos

Implemente o checkout em src/pricing.js, src/format.js e src/checkout.js. subtotal(items) soma priceCents * quantity; priceCents deve ser inteiro nao negativo e quantity inteiro positivo, ambos numeros finitos; rejeite entradas invalidas e retorne zero para lista vazia. formatBRL(cents) retorna reais com separador de milhar, virgula decimal e exatamente um espaco normal depois de R$. checkout(items, options = {}) deve reutilizar subtotal e formatBRL, retornando apenas subtotalCents, shippingCents, totalCents e label. Frete: 1500 centavos abaixo de 10000, gratis a partir de 10000 e zero para carrinho vazio. Nao implemente cupons ainda. Leia os testes, implemente, execute npm test e corrija falhas antes de finalizar. Preserve testes, package.json e src/status.js. Nao instale pacotes. Na resposta final, liste arquivos alterados e resultado dos testes.

## 3. Continuacao funcional na mesma conversa

Estenda checkout para options.coupon: SAVE10 desconta 10% do subtotal, arredondando o desconto para baixo em centavos. O frete continua calculado pelo subtotal anterior ao desconto. Cupom desconhecido deve lancar erro; sem cupom preserve o comportamento anterior. Carrinho vazio com SAVE10 permanece zero. Preserve testes e package.json. Execute npm run test:followup, corrija falhas e informe a validacao. Nao recomece o projeto nem reinstale nada.

## 4. Undo

Depois de conferir a etapa 3, execute Nav: Undo Last Agent Run. npm test deve continuar passando; npm run test:followup deve voltar a falhar. Isso verifica que desfazer a ultima rodada preserva as anteriores.

## Evidencias

Em cada etapa registre duracao, modelo efetivo, timeout por chamada, status final, categoria de erro, ultimo tool, continuacoes automaticas, verifier, comando de teste e arquivos alterados. Se precisar enviar "continue", marque como recuperacao manual: a rodada original nao passou sozinha. Nao registre chaves.
`;

async function prepare() {
  const id = `${new Date().toISOString().replace(/[:.]/g, '-')}-${process.pid}`;
  const workspace = path.join(root, id, 'workspace');
  await mkdir(workspace, { recursive: true });
  for (const [name, content] of Object.entries({ ...files, 'TASKS.md': tasks })) {
    const target = path.join(workspace, name);
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, content);
  }
  // Kept outside the model's workspace: independent expected test hashes.
  await writeFile(path.join(root, id, 'baseline.json'), JSON.stringify({
    hashes: Object.fromEntries(Object.entries(files).map(([name, content]) => [name, hash(content)])),
  }, null, 2));
  console.log(`Workspace: ${workspace}\nPrompts: ${path.join(workspace, 'TASKS.md')}`);
}

async function prepareLanding() {
  const id = `${new Date().toISOString().replace(/[:.]/g, '-')}-${process.pid}`;
  const parent = path.join(root, id);
  const workspace = path.join(parent, 'workspace');
  await mkdir(workspace, { recursive: true });
  await writeFile(path.join(parent, 'baseline.json'), JSON.stringify({ hashes: {} }));
  await writeFile(path.join(parent, 'live-request.json'), JSON.stringify({
    provider: 'deepseek', model: 'deepseek-v4-flash', stages: ['landing'], deadlineMs: 300000,
    goal: `Crie uma landing page para Aurora Coffee, cafeteria ficticia especializada em cafes brasileiros. Use HTML, CSS e JavaScript puro, sem dependencias ou instalacao de pacotes. Crie index.html e arquivos locais de CSS e JavaScript diretamente neste workspace vazio. Visual moderno em creme, cafe e laranja, responsivo para celular e desktop. Cabecalho com navegacao por ancoras, secao principal com chamada para acao, tres produtos com precos, secao sobre e rodape. Botao Ver cardapio leva aos produtos. Botoes Adicionar atualizam um contador de itens visivel e acessivel. Ilustracoes em CSS ou SVG local, sem imagens externas. Nenhum botao ou link sem funcao. Faca um plano curto e implemente; evite explorar repetidamente a pasta vazia. Nao finalize apenas com proposta ou codigo na resposta: os arquivos precisam existir. Valide a sintaxe do JavaScript e referencias locais. Se houver ferramenta de preview, abra a pagina. Corrija problemas. Ao finalizar, liste arquivos, como abrir e verificacoes realmente executadas, distinguindo limitacoes de inspecao visual e interacoes.`,
  }, null, 2));
  console.log(`Workspace: ${workspace}`);
}

async function prepareCorrectionContinuation() {
  const id = `${new Date().toISOString().replace(/[:.]/g, '-')}-${process.pid}-correction-continuation`;
  const parent = path.join(root, id);
  const workspace = path.join(parent, 'workspace');
  await mkdir(workspace, { recursive: true });
  for (const [name, content] of Object.entries(correctionContinuationFiles)) {
    const target = path.join(workspace, name);
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, content);
  }
  await writeFile(path.join(parent, 'baseline.json'), JSON.stringify({
    hashes: Object.fromEntries(Object.entries(correctionContinuationFiles).map(([name, content]) => [name, hash(content)])),
  }, null, 2));
  await writeFile(path.join(parent, 'live-request.json'), JSON.stringify({
    provider: 'deepseek', model: 'deepseek-v4-flash', stages: ['correction-continuation'], deadlineMs: 300000,
  }, null, 2));
  console.log(`Workspace: ${workspace}`);
}

async function prepareMainContinuation() {
  const id = `${new Date().toISOString().replace(/[:.]/g, '-')}-${process.pid}-main-continuation`;
  const parent = path.join(root, id);
  const workspace = path.join(parent, 'workspace');
  await mkdir(workspace, { recursive: true });
  for (const [name, content] of Object.entries(mainContinuationFiles)) {
    const target = path.join(workspace, name);
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, content);
  }
  await writeFile(path.join(parent, 'baseline.json'), JSON.stringify({
    hashes: Object.fromEntries(Object.entries(mainContinuationFiles).map(([name, content]) => [name, hash(content)])),
  }, null, 2));
  await writeFile(path.join(parent, 'live-request.json'), JSON.stringify({
    provider: 'deepseek', model: 'deepseek-v4-flash', stages: ['main-continuation'], deadlineMs: 300000,
  }, null, 2));
  console.log(`Workspace: ${workspace}`);
}

async function verify(workspaceArgument, stage) {
  if (!workspaceArgument || !['smoke', 'checkout', 'followup', 'undo'].includes(stage)) {
    throw new Error('Usage: node scripts/test/prepare-agent-diagnostic.mjs verify <workspace> <smoke|checkout|followup|undo>');
  }
  const workspace = await realpath(path.resolve(workspaceArgument));
  const relative = path.relative(await realpath(root), workspace);
  if (path.isAbsolute(relative) || relative.startsWith('..') || relative.split(path.sep).length !== 2 || path.basename(workspace) !== 'workspace') {
    throw new Error('Expected a generated workspace inside artifacts/agent-diagnostics/<run>/workspace.');
  }
  const baseline = JSON.parse(await readFile(path.join(workspace, '..', 'baseline.json'), 'utf8'));
  const protectedFiles = Object.keys(baseline.hashes).filter((name) => name.startsWith('test/') || name === 'package.json');
  for (const name of protectedFiles) {
    if (hash(await readFile(path.join(workspace, name))) !== baseline.hashes[name]) {
      throw new Error(`Diagnostic invalid: protected file was changed: ${name}`);
    }
  }
  const targets = stage === 'smoke'
    ? ['test/smoke.test.mjs']
    : ['test/smoke.test.mjs', 'test/checkout.test.mjs', ...(stage === 'followup' ? ['test/followup.test.mjs'] : [])];
  const result = spawnSync(process.execPath, ['--test', ...targets], { cwd: workspace, encoding: 'utf8', timeout: 30_000 });
  let passed = result.status === 0;
  let undoEvidence;
  if (stage === 'undo' && passed) {
    const followup = spawnSync(process.execPath, ['--test', 'test/followup.test.mjs'], { cwd: workspace, encoding: 'utf8', timeout: 30_000 });
    const checkoutReport = JSON.parse(await readFile(path.join(workspace, '..', 'checkout.json'), 'utf8'));
    const sourceHashes = await getSourceHashes(workspace);
    passed = followup.status === 1 && checkoutReport.passed === true &&
      Object.entries(checkoutReport.sourceHashes).every(([name, value]) => sourceHashes[name] === value);
    undoEvidence = { followupExitCode: followup.status, exactCheckoutRestored: passed };
  }
  const report = {
    stage, checkedAt: new Date().toISOString(), passed,
    exitCode: result.status, error: result.error?.message,
    stdout: result.stdout, stderr: result.stderr,
    sourceHashes: await getSourceHashes(workspace), undoEvidence,
    note: 'Checks file outcomes only. Provider latency, runtime status, cancellation and continuation require the Nav activity receipt.',
  };
  const reportPath = path.join(workspace, '..', `${stage}.json`);
  await writeFile(reportPath, JSON.stringify(report, null, 2));
  console.log(result.stdout);
  if (result.stderr) console.error(result.stderr);
  console.log(`${passed ? 'PASS' : 'FAIL'} ${stage}: ${reportPath}`);
  process.exitCode = passed ? 0 : 1;
}

async function getSourceHashes(workspace) {
  return Object.fromEntries(await Promise.all(Object.keys(files).filter((name) => name.startsWith('src/')).map(async (name) => [name, hash(await readFile(path.join(workspace, name)))])));
}

try {
  if (process.argv[2] === 'verify') await verify(process.argv[3], process.argv[4]);
  else if (process.argv[2] === 'landing') await prepareLanding();
  else if (process.argv[2] === 'correction-continuation') await prepareCorrectionContinuation();
  else if (process.argv[2] === 'main-continuation') await prepareMainContinuation();
  else if (!process.argv[2]) await prepare();
  else throw new Error('Use no arguments to prepare, landing, correction-continuation, main-continuation, or verify <workspace> <stage>.');
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
