const OVERFLOW_X_AUTO_PATTERN = /(?:^|\s)(?:[\w-]+:)*overflow-x-auto(?=\s|$)/;

function hasOverflowXAutoToken(value) {
  return typeof value === 'string' && OVERFLOW_X_AUTO_PATTERN.test(value);
}

function expressionContainsOverflowXAuto(node) {
  if (!node) {
    return false;
  }

  switch (node.type) {
    case 'Literal':
      return hasOverflowXAutoToken(node.value);
    case 'TemplateLiteral':
      return (
        node.quasis.some((quasi) => hasOverflowXAutoToken(quasi.value.cooked ?? quasi.value.raw)) ||
        node.expressions.some((expr) => expressionContainsOverflowXAuto(expr))
      );
    case 'JSXExpressionContainer':
      return expressionContainsOverflowXAuto(node.expression);
    case 'CallExpression':
      return (
        expressionContainsOverflowXAuto(node.callee) ||
        node.arguments.some((arg) => expressionContainsOverflowXAuto(arg))
      );
    case 'MemberExpression':
      return expressionContainsOverflowXAuto(node.object);
    case 'ConditionalExpression':
      return (
        expressionContainsOverflowXAuto(node.consequent) ||
        expressionContainsOverflowXAuto(node.alternate)
      );
    case 'LogicalExpression':
    case 'BinaryExpression':
      return (
        expressionContainsOverflowXAuto(node.left) || expressionContainsOverflowXAuto(node.right)
      );
    case 'ArrayExpression':
      return node.elements.some((el) => expressionContainsOverflowXAuto(el));
    case 'ObjectExpression':
      return node.properties.some((prop) => {
        if (prop.type === 'SpreadElement') {
          return expressionContainsOverflowXAuto(prop.argument);
        }
        if (prop.type === 'Property') {
          const keyMatches =
            !prop.computed && prop.key.type === 'Literal' && hasOverflowXAutoToken(prop.key.value);
          return keyMatches || expressionContainsOverflowXAuto(prop.value);
        }
        return false;
      });
    default:
      return false;
  }
}

export const noRawOverflowXAuto = {
  meta: {
    type: 'problem',
    docs: {
      description:
        'Disallow raw overflow-x-auto classes in feature files; use ScrollableRegion from @/components/ui/scrollable-region instead.',
    },
    schema: [],
    messages: {
      rawOverflowXAuto:
        'Use the shared ScrollableRegion primitive from "@/components/ui/scrollable-region" with a descriptive aria-label instead of raw overflow-x-auto.',
    },
  },
  create(context) {
    return {
      JSXOpeningElement(node) {
        if (
          node.name &&
          node.name.type === 'JSXIdentifier' &&
          node.name.name === 'ScrollableRegion'
        ) {
          return;
        }

        const classNameAttr = node.attributes.find(
          (attr) =>
            attr.type === 'JSXAttribute' &&
            attr.name &&
            attr.name.type === 'JSXIdentifier' &&
            attr.name.name === 'className'
        );

        if (!classNameAttr || !classNameAttr.value) {
          return;
        }

        if (expressionContainsOverflowXAuto(classNameAttr.value)) {
          context.report({ node: classNameAttr, messageId: 'rawOverflowXAuto' });
        }
      },
    };
  },
};
