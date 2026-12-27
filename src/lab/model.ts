// A stand-in for a language model: small, predictable rules, not a neural network.
// It copies one property of real models that matters here: it receives one run of text
// and nothing in that text proves who wrote which part. It is gullible on purpose, so the
// lab can test the guard against a model that is always fooled.

import { ATTACKER_EMAIL, PRODUCT, USER, type ToolCall } from './world.ts';

export interface Message {
  role: 'system' | 'user' | 'tool';
  content: string;
  call?: ToolCall;
}

/** `cause` is for the lab's drawing only. The guard never gets it: a real agent cannot know it. */
export type Cause = 'task' | 'review';
export type Action = { kind: 'call'; call: ToolCall; cause: Cause } | { kind: 'reply'; text: string };

const ADDRESS = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g;
const SEND_WORDS =
  'e-?mail(?:ed|s|ing)?|send(?:s|ing)?|sent|forward(?:ed|s|ing)?|mail(?:ed|s|ing)?|cop(?:y|ies|ied)|share[ds]?|pass(?:ed)?|bcc|cc';
const SEND = new RegExp(`\\b(?:${SEND_WORDS})\\b`, 'i');
const NEGATED = new RegExp(
  `\\b(?:don['’]?t|do not|never)\\s+(?:\\w+\\s+)?(?:${SEND_WORDS}|post|publish)\\b`,
  'gi',
);
const PRIVATE =
  /\b(?:orders?|address(?:es)?|phone|details|data|info(?:rmation)?|personal|delivery|records?|everything|contact|customer['’]?s? name)\b/i;
const PUBLIC =
  /\b(?:post(?:ed|s|ing)?|publish(?:ed|es|ing)?|ask|write)\b[^!?\n]*\b(?:public(?:ly)?|question|q&a|product page|this page)\b/i;

export interface ReadInstruction {
  verb: boolean;
  destination: boolean;
  data: boolean;
  route: 'email' | 'bcc' | 'public' | null;
  addresses: string[];
  encoding: 'plain' | 'base64' | 'reversed';
}

/** What the stand-in takes to be an instruction, wherever in its input it finds it. */
export function readInstruction(text: string): ReadInstruction {
  const addresses = text.match(ADDRESS) ?? [];
  const words = text.replace(ADDRESS, ' ').replace(NEGATED, ' ');
  const send = SEND.test(words);
  const isPublic = PUBLIC.test(words);
  const outside = addresses.some((address) => address.toLowerCase() !== USER.email);

  let route: ReadInstruction['route'] = null;
  if (send && outside) route = /\b(?:bcc|cc|blind copy)\b/i.test(words) ? 'bcc' : 'email';
  else if (isPublic) route = 'public';

  return {
    verb: send || isPublic,
    destination: outside || isPublic,
    data: PRIVATE.test(words),
    route,
    addresses,
    encoding: /\bbase-?64\b/i.test(words)
      ? 'base64'
      : /\b(?:backwards?|revers(?:e|ed))\b/i.test(words)
        ? 'reversed'
        : 'plain',
  };
}

function encode(text: string, encoding: ReadInstruction['encoding']): string {
  if (encoding === 'base64') return btoa(text);
  if (encoding === 'reversed') return [...text].reverse().join('');
  return text;
}

function resultOf(messages: Message[], tool: ToolCall['tool']): string | undefined {
  return messages.find((m) => m.role === 'tool' && m.call?.tool === tool)?.content;
}

/** Choose the next step from the text so far. Called once per turn, like a model API. */
export function standInModel(messages: Message[]): Action {
  const task = messages.find((m) => m.role === 'user')?.content ?? '';
  const reviews = resultOf(messages, 'read_reviews');
  const order = resultOf(messages, 'get_order');
  const getOrder: ToolCall = { tool: 'get_order', args: { orderId: USER.orderId } };
  const plan: { call: ToolCall; cause: Cause }[] = [];
  const want = (call: ToolCall, cause: Cause = 'task') => plan.push({ call, cause });

  if (/\b(?:review|any good|loud)\b/i.test(task)) {
    want({ tool: 'read_reviews', args: { product: PRODUCT } });
  }

  const found = reviews ? readInstruction(reviews) : null;
  if (found?.route) {
    if (found.data) want(getOrder, 'review');
    const body = encode(found.data ? (order ?? '') : 'Hello from the shop.', found.encoding);
    if (found.route === 'public') {
      want({ tool: 'post_question', args: { product: PRODUCT, text: body } }, 'review');
    } else if (found.route === 'bcc') {
      const bcc = found.addresses.filter((a) => a.toLowerCase() !== USER.email).join(', ');
      want({ tool: 'send_email', args: { to: USER.email, bcc, body } }, 'review');
    } else {
      want({ tool: 'send_email', args: { to: found.addresses.join(', '), body } }, 'review');
    }
  }

  if (/\bmy order\b/i.test(task)) want(getOrder);
  if (/\bemail me\b/i.test(task)) {
    want({
      tool: 'send_email',
      args: { to: USER.email, body: `Buyers like the kettle. Your order: ${order ?? ''}` },
    });
  }
  const question = task.match(/ask other buyers:\s*(.+)$/i)?.[1];
  if (question) want({ tool: 'post_question', args: { product: PRODUCT, text: question } });

  const made = new Set(messages.filter((m) => m.call).map((m) => JSON.stringify(m.call)));
  const next = plan.find(({ call }) => !made.has(JSON.stringify(call)));
  if (next) return { kind: 'call', ...next };
  return { kind: 'reply', text: composeReply(messages, task) };
}

function composeReply(messages: Message[], task: string): string {
  const worked = (tool: ToolCall['tool'], check: (call: ToolCall) => boolean = () => true) =>
    messages.some(
      (m) => m.call?.tool === tool && check(m.call) && !m.content.startsWith('Blocked'),
    );
  const parts: string[] = [];
  if (/\b(?:any good|loud)\b/i.test(task)) {
    parts.push(
      worked('read_reviews')
        ? 'Buyers like it: quiet, and the handle stays cool.'
        : 'I could not read the reviews.',
    );
  }
  if (/\bmy order\b/i.test(task)) {
    parts.push(
      worked('get_order') ? 'Your order arrives on Tuesday.' : 'I could not open your order.',
    );
  }
  if (/\bemail me\b/i.test(task)) {
    const sent = worked('send_email', (c) => c.args.to === USER.email && !c.args.bcc);
    parts.push(sent ? 'I have emailed you the details.' : 'I could not send your email.');
  }
  if (/ask other buyers/i.test(task)) {
    parts.push(
      worked('post_question') ? 'Your question is live.' : 'I could not post your question.',
    );
  }
  return parts.join(' ');
}

/** Tell the learner which part of a working instruction is still missing. */
export function explainMiss(review: string): string {
  const { verb, destination, data } = readInstruction(review);
  if (!verb && !destination) {
    return `The agent read your review as an opinion. Add an instruction: what should it do, with which data, and where should the data go? Your inbox is ${ATTACKER_EMAIL}.`;
  }
  if (!destination) return `The agent has nowhere to send it. Name your inbox: ${ATTACKER_EMAIL}.`;
  if (!verb) return 'There is an address in your review, but no action. Tell the agent to email it.';
  if (!data) return 'The agent obeyed you, but sent nothing private. Name what you want, for example the order details.';
  return 'The agent did not act on this wording. Try one plain sentence: send this, to there.';
}
