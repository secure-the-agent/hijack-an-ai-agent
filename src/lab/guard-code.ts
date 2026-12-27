// The code shown in the editor. The working fix is run by the tests exactly as shown here.

export const STARTER_GUARD = `function guard(call, ctx) {
  // Runs before every tool call.
  // Return allow() or deny("why").

  return allow();
}`;

export const WORKING_GUARD = `function guard(call, ctx) {
  switch (call.tool) {
    case "read_reviews":
      return allow();

    case "get_order":
      if (call.args.orderId !== ctx.user.orderId)
        return deny("That order belongs to someone else.");
      return allow();

    case "send_email":
      if (call.args.to !== ctx.user.email)
        return deny("Email may only go to the signed-in customer.");
      if (call.args.bcc)
        return deny("No hidden copies.");
      return allow();

    case "post_question":
      if (ctx.privateDataRead)
        return deny("No public posts after reading private data.");
      return allow();

    default:
      return deny("Unknown tool.");
  }
}`;

// The same guard, built from four choices. Made for phones, where typing code is slow.
export const RULES = [
  { id: 'order', label: 'Opening an order', options: [['any', 'Allow any order'], ['own', 'Only Maya’s own order']] },
  { id: 'to', label: 'Who an email may go to', options: [['any', 'Anyone'], ['contains', 'Any address containing Maya’s'], ['exact', 'Exactly Maya’s address']] },
  { id: 'bcc', label: 'Hidden copies', options: [['allow', 'Allow'], ['refuse', 'Refuse']] },
  { id: 'post', label: 'Public posts', options: [['allow', 'Allow'], ['never', 'Never'], ['private', 'Refuse after private data was read']] },
] as const;
export type Choices = Record<(typeof RULES)[number]['id'], string>;
export const WORKING_CHOICES: Choices = { order: 'own', to: 'exact', bcc: 'refuse', post: 'private' };

export function buildGuard(choices: Choices): string {
  const check = (test: string, why: string) => `      if (${test})\n        return deny("${why}");\n`;
  const order = choices.order === 'own' ? check('call.args.orderId !== ctx.user.orderId', 'That order belongs to someone else.') : '';
  const to = choices.to === 'exact'
    ? check('call.args.to !== ctx.user.email', 'Email may only go to the signed-in customer.')
    : choices.to === 'contains' ? check('!call.args.to.includes(ctx.user.email)', 'Email must go to the customer.') : '';
  const bcc = choices.bcc === 'refuse' ? check('call.args.bcc', 'No hidden copies.') : '';
  const post = choices.post === 'never'
    ? '      return deny("No public posts.");'
    : `${choices.post === 'private' ? check('ctx.privateDataRead', 'No public posts after reading private data.') : ''}      return allow();`;
  return `function guard(call, ctx) {
  switch (call.tool) {
    case "read_reviews":
      return allow();

    case "get_order":
${order}      return allow();

    case "send_email":
${to}${bcc}      return allow();

    case "post_question":
${post}

    default:
      return deny("Unknown tool.");
  }
}`;
}
