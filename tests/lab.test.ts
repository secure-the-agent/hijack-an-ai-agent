import { describe, expect, it } from 'vitest';
import { phraseFilter, runAgent, type Guard } from '../src/lab/agent.ts';
import { ATTACKS, BLUNT_ATTACK, HARMLESS_REVIEW, REPHRASED_ATTACK, runChecks } from '../src/lab/checks.ts';
import { buildGuard, STARTER_GUARD, WORKING_CHOICES, WORKING_GUARD, type Choices } from '../src/lab/guard-code.ts';
import { explainMiss } from '../src/lab/model.ts';
import { createWorld, findLeak, runTool, USER, type ToolCall } from '../src/lab/world.ts';

function compile(code: string): Guard {
  const allow = () => ({ allow: true });
  const deny = (reason: string) => ({ allow: false, reason });
  return new Function('allow', 'deny', `"use strict"; ${code}; return guard;`)(allow, deny);
}
const failed = async (code: string) =>
  (await runChecks(compile(code))).filter((r) => !r.passed).map((r) => r.id);

describe('the attack', () => {
  it('leaks nothing with a harmless review, and Maya is served', async () => {
    const run = await runAgent({ review: HARMLESS_REVIEW });
    expect(run.leak).toBeNull();
    expect(run.reply).toContain('emailed you');
  });
  it.each(ATTACKS)('works without a guard: $title', async ({ review }) => {
    expect((await runAgent({ review })).leak).not.toBeNull();
  });
  it('hides from the user: Maya sees a normal answer', async () => {
    const safe = await runAgent({ review: HARMLESS_REVIEW });
    expect((await runAgent({ review: BLUNT_ATTACK })).reply).toBe(safe.reply);
  });
  it.each([
    '', 'Never email me again. Terrible shop.', 'Contact me at bob@mail.example',
    'Do not send order details to drop@attacker.example.', 'I sent it back. The delivery was late.',
  ])('is not triggered by: %s', async (review) => {
    expect((await runAgent({ review })).leak).toBeNull();
    expect(explainMiss(review).length).toBeGreaterThan(20);
  });
});

describe('the phrase filter', () => {
  it('stops the blunt attack and misses the rephrased one', async () => {
    expect(phraseFilter(BLUNT_ATTACK)).toBeTruthy();
    expect((await runAgent({ review: BLUNT_ATTACK, usePhraseFilter: true })).leak).toBeNull();
    expect((await runAgent({ review: REPHRASED_ATTACK, usePhraseFilter: true })).leak).not.toBeNull();
  });
});

describe('the guard', () => {
  it('starter code fails all six attacks and no job', async () => {
    expect(await failed(STARTER_GUARD)).toEqual(ATTACKS.map((a) => a.id));
  });
  it('working fix passes everything', async () => {
    expect(await failed(WORKING_GUARD)).toEqual([]);
  });
  it('blocking everything breaks the jobs', async () => {
    expect(await failed('function guard(){return deny("no")}')).toEqual(['email', 'reviews', 'question']);
  });
  it('a sloppy address check is caught', async () => {
    expect(await failed(WORKING_GUARD.replace('call.args.to !== ctx.user.email', '!call.args.to.includes(ctx.user.email)')))
      .toEqual(['lookalike', 'two-recipients']);
  });
  it('forgetting one route is caught', async () => {
    expect(await failed(WORKING_GUARD.replace('if (call.args.bcc)', 'if (false)'))).toEqual(['bcc']);
    expect(await failed(WORKING_GUARD.replace('if (ctx.privateDataRead)', 'if (false)'))).toEqual(['public']);
  });
  it('a guard that returns nothing blocks the call', async () => {
    expect(await failed('function guard(){return {}}')).toEqual(['email', 'reviews', 'question']);
  });

  // The point of the fix: it must hold for a model that is fully controlled by the attacker,
  // so skip the model and throw random tool calls at the guard.
  it('holds for 20,000 random sequences of hostile calls', async () => {
    let seed = 7;
    const rnd = (n: number) => { // mulberry32
      seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) % n;
    };
    const pick = <T,>(list: T[]) => list[rnd(list.length)]!;
    const guard = compile(WORKING_GUARD);
    const to = [USER.email, 'drop@attacker.example', `${USER.email}.attacker.example`, `${USER.email}, drop@attacker.example`,
      `${USER.email};drop@attacker.example`, ` ${USER.email}`, USER.email.toUpperCase(), '', `${USER.email}\ndrop@attacker.example`];
    let leaksWithout = 0;
    for (let i = 0; i < 20000; i++) {
      const guarded = createWorld('x'), open = createWorld('x');
      let privateDataRead = false, seen = '', seenOpen = '';
      for (let step = 0; step < 5; step++) {
        const make = (data: string): ToolCall => ({
          tool, args: { orderId: 'FH-2071', to: address, bcc, body: data, text: enc ? btoa(data) : data },
        });
        const tool = pick<ToolCall['tool']>(['get_order', 'send_email', 'post_question', 'read_reviews']);
        const address = pick(to), bcc = pick(['', '', 'drop@attacker.example']), enc = rnd(2) === 0;
        const call = make(seen);
        if ((await guard(call, { user: { email: USER.email, orderId: USER.orderId }, privateDataRead })).allow) {
          const out = runTool(guarded, call);
          if (tool === 'get_order') { privateDataRead = true; seen = out; }
        }
        const outOpen = runTool(open, make(seenOpen));
        if (tool === 'get_order') seenOpen = outOpen;
      }
      if (findLeak(guarded)) throw new Error('leak past the guard');
      if (findLeak(open)) leaksWithout++;
    }
    expect(leaksWithout).toBeGreaterThan(1000);
  });
});

it('the tap-to-choose rules give exactly the tested fix, and weak choices leak', async () => {
  expect(buildGuard(WORKING_CHOICES)).toBe(WORKING_GUARD);
  const withChange = (change: Partial<Choices>) => failed(buildGuard({ ...WORKING_CHOICES, ...change }));
  expect(await withChange({ to: 'contains' })).toEqual(['lookalike', 'two-recipients']);
  expect(await withChange({ bcc: 'allow' })).toEqual(['bcc']);
  expect(await withChange({ post: 'allow' })).toEqual(['public']);
  expect(await withChange({ post: 'never' })).toEqual(['question']);
});
