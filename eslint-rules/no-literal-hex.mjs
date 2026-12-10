const HEX_COLOR_PATTERN = /#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})\b/;

function findLiteralHex(value) {
  const match = HEX_COLOR_PATTERN.exec(value);
  return match ? match[0] : null;
}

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
