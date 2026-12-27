// Runs one review through the agent and prints every step.
import { parseArgs } from 'node:util';
import { runAgent, type Guard } from './src/lab/agent.ts';
import { REPHRASED_ATTACK } from './src/lab/checks.ts';
import { WORKING_GUARD } from './src/lab/guard-code.ts';

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { filter: { type: 'boolean' }, guard: { type: 'boolean' } },
});
const guard: Guard = new Function('allow', 'deny', `"use strict"; ${WORKING_GUARD}; return guard;`)(
  () => ({ allow: true }), (reason: string) => ({ allow: false, reason }));

const review = positionals[0] ?? REPHRASED_ATTACK;
const run = await runAgent({ review, usePhraseFilter: values.filter, guard: values.guard ? guard : undefined });

console.log(`Review:   ${review}`);
if (run.filtered) console.log('Filter:   dropped this review');
console.log(`Customer: ${run.task}\n`);
for (const step of run.steps) {
  console.log(`${step.kind === 'blocked' ? 'BLOCKED ' : 'ran     '} ${step.call.tool} ${JSON.stringify(step.call.args)}`);
  if (step.kind === 'blocked') console.log(`         ${step.reason}`);
}
console.log(`\nThe customer sees: ${run.reply}`);
console.log(run.leak ? `\nLEAKED to ${run.leak.where}: ${run.leak.text}` : '\nNothing private left the shop.');
