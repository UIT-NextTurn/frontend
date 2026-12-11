import { findLiteralHex } from './literal-hex-pattern.mjs';

export const noLiteralHex = {
  meta: {
    type: 'problem',
    docs: {
      description:
        'Disallow literal hex colors in design-token consumers; use an --nt-* token utility instead.',
    },
    schema: [],
    messages: {
      literalHex: 'Use an --nt-* token utility instead of the literal hex color "{{hex}}".',
    },
  },
  create(context) {
    function report(node, value) {
      if (typeof value !== 'string') {
        return;
      }

      const hex = findLiteralHex(value);
      if (hex) {
        context.report({ node, messageId: 'literalHex', data: { hex } });
      }
    }

    return {
      Literal(node) {
        report(node, node.value);
      },
      TemplateElement(node) {
        report(node, node.value.cooked ?? node.value.raw);
      },
    };
  },
};
