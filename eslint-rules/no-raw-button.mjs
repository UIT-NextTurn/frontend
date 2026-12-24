export const noRawButton = {
  meta: {
    type: 'problem',
    docs: {
      description:
        'Disallow raw <button> elements in feature files; use Button from @/components/ui/button instead.',
    },
    schema: [],
    messages: {
      rawButton:
        'Use the shared Button primitive from "@/components/ui/button" instead of a raw <button> element.',
    },
  },
  create(context) {
    return {
      JSXOpeningElement(node) {
        if (node.name && node.name.type === 'JSXIdentifier' && node.name.name === 'button') {
          context.report({ node, messageId: 'rawButton' });
        }
      },
    };
  },
};
