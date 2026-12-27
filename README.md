# Hijack an AI agent, then fix it

A small support agent with a real security hole, the attacks that use it, and a fix with tests.

The agent reads product reviews. A stranger can write a review. One sentence in it is enough to make the agent mail a customer's address to the stranger. This is indirect prompt injection.

Do it in the browser, without installing anything: **https://securetheagent.com/labs/hijack-an-ai-agent**

## Run it

You need Node 22.18 or newer. Nothing to install for this part.

```sh
node attack.ts                       # the attack works
node attack.ts --filter              # a phrase filter doesn't stop it
node attack.ts --guard               # the fix does
node attack.ts "Your own review"     # try your own, with or without --filter and --guard
```

The tests:

```sh
npm install
npm test
```

They prove that all six attacks work without the fix, that the fix stops all six, and that three normal jobs still work with it. They also send 20,000 random sequences of hostile tool calls at the fix, with no model involved.

## The fix

Don't try to recognise bad text. Check every tool call before it runs, using facts the model can't change: who is signed in, and whether private data has been read in this run.

The code is `WORKING_GUARD` in [`src/lab/guard-code.ts`](src/lab/guard-code.ts).

| File | What it is |
|---|---|
| `src/lab/world.ts` | The shop, its four tools, and the test for a leak |
| `src/lab/agent.ts` | The agent loop, the phrase filter, the place where the guard runs |
| `src/lab/model.ts` | The stand-in for a language model |
| `src/lab/checks.ts` | Six attacks and three normal jobs |

## What this does not show

- **The model is a stand-in.** It is a set of rules, gullible on purpose. It says nothing about how often a real model falls for these reviews. It is gullible because the fix has to hold even when the model is fooled.
- The guard fits this shop and its four tools. Another agent needs its own rules.
- The guard limits where data can go. It doesn't make the text of an allowed email true.

To try the same attacks on a real open model on your own computer, start [Ollama](https://ollama.com), pull a model that can use tools, and run `npm run real-model -- <model> 5`.

## Rules of use

Everything here attacks only the invented shop in this repo. All names, addresses and orders are made up. Don't use these reviews on systems that aren't yours.

Made with AI and tested by running it. Found a review that gets past the guard? Open an issue. That is the most useful thing you can send.

MIT licence. Part of [Secure the Agent](https://securetheagent.com), which has free lessons and a paid course.
