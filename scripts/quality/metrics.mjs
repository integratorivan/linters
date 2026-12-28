import { append, history } from './history.mjs';

const outcomes = ['useful', 'noise', 'workaround', 'regression'];

function timingSummary([source, { times, failures }]) {
  const sorted = times.toSorted((a, b) => a - b);

  const percentile = (fraction) => sorted[Math.ceil(sorted.length * fraction) - 1];

  return { source, runs: sorted.length, failures, p50ms: percentile(0.5), p95ms: percentile(0.95) };
}

function summarize() {
  const runs = new Map();
  const rules = new Map();

  function rowFor(rule) {
    if (!rules.has(rule))
      rules.set(rule, { rule, hits: 0, useful: 0, noise: 0, workaround: 0, regression: 0 });

    return rules.get(rule);
  }

  for (const entry of history()) {
    if (entry.outcome) {
      if (outcomes.includes(entry.outcome)) rowFor(entry.rule)[entry.outcome]++;
      continue;
    }

    const { source, durationMs, failed, hits } = entry;

    if (!runs.has(source)) runs.set(source, { times: [], failures: 0 });

    const run = runs.get(source);

    run.times.push(durationMs);
    if (failed) run.failures++;

    for (const [rule, count] of Object.entries(hits)) rowFor(rule).hits += count;
  }

  const checks = Array.from(runs, timingSummary);

  return { checks, rules: [...rules.values()].sort((a, b) => b.hits - a.hits) };
}

const args = process.argv.slice(2);
const [command, rule, outcome] = args;

const feedback = command === 'feedback' && args.length === 3 && outcomes.includes(outcome);

if (args.length === 0) {
  const report = summarize();

  console.log('Локальные проверки за 30 дней. Время в миллисекундах.');
  console.table(report.checks);
  console.log('Срабатывания Oxlint и оценки ревью.');
  console.table(report.rules);
} else if (command === '--json' && args.length === 1) {
  console.log(JSON.stringify(summarize(), null, 2));
} else if (feedback) {
  if (process.env.CI) throw new Error('Обратную связь записывают локально.');
  if (!/^@?[\w-]+(?:\/[\w-]+)*$/u.test(rule)) throw new Error('Укажи идентификатор правила.');

  append({ rule, outcome });
  console.log('Записано', rule, outcome);
} else {
  throw new Error('Используй --json или feedback <правило> <useful|noise|workaround|regression>');
}
