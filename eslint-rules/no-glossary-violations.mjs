const TECHNICAL_JSX_ATTRIBUTES = new Set([
  'action',
  'autoComplete',
  'className',
  'd',
  'fill',
  'form',
  'href',
  'htmlFor',
  'id',
  'inputMode',
  'key',
  'method',
  'name',
  'rel',
  'role',
  'src',
  'stroke',
  'target',
  'type',
  'viewBox',
]);

const GLOSSARY_RULES = [
  {
    pattern: /\bMVP\b/,
    messageId: 'bannedJargon',
  },
  {
    pattern: /\bKeycloak\b/i,
    messageId: 'bannedVendor',
  },
  {
    pattern: /\bFlyway\b/i,
    messageId: 'bannedVendor',
  },
  {
    pattern: /xóa mềm/i,
    messageId: 'bannedJargon',
  },
  {
    pattern: /toàn nền tảng,\s*trước lọc/i,
    messageId: 'bannedJargon',
  },
  {
    pattern: /hệ thống/i,
    messageId: 'avoidedSystemTerm',
  },
  {
    pattern: /(?:^|[^\p{L}])(tổ chức)(?=$|[^\p{L}])/iu,
    messageId: 'avoidedTenantTerm',
  },
];

function isTechnicalContext(node) {
  const parent = node.parent;
  if (!parent) {
    return false;
  }

  if (
    parent.type === 'ImportDeclaration' ||
    parent.type === 'ExportNamedDeclaration' ||
    parent.type === 'ExportAllDeclaration' ||
    parent.type === 'TSLiteralType'
  ) {
    return true;
  }

  if (parent.type === 'Property' && parent.key === node && !parent.computed) {
    return true;
  }

  if (parent.type === 'MemberExpression' && parent.property === node && !parent.computed) {
    return true;
  }

  if (parent.type === 'JSXAttribute' && parent.name && parent.name.type === 'JSXIdentifier') {
    const attrName = parent.name.name;
    if (TECHNICAL_JSX_ATTRIBUTES.has(attrName) || attrName.startsWith('data-')) {
      return true;
    }
  }

  return false;
}

function isUrlOrPath(value) {
  const trimmed = value.trim();
  return (
    trimmed.startsWith('/') ||
    trimmed.startsWith('http://') ||
    trimmed.startsWith('https://') ||
    trimmed.startsWith('mock-keycloak-')
  );
}

export const noGlossaryViolations = {
  meta: {
    type: 'problem',
    docs: {
      description:
        'Disallow leaked engineering jargon and avoided glossary terms in user-facing UI and BFF copy.',
    },
    schema: [],
    messages: {
      bannedJargon:
        'Do not expose internal engineering or product-milestone jargon ("{{term}}") in user-facing copy.',
      bannedVendor:
        'Do not expose internal infrastructure vendor name ("{{term}}") in user-facing copy.',
      avoidedSystemTerm:
        'Avoid glossary term "{{term}}"; use "Nền tảng" / "nền tảng" per GLOSSARY.md.',
      avoidedTenantTerm: 'Avoid glossary term "{{term}}"; use "Cơ sở" / "cơ sở" per GLOSSARY.md.',
    },
  },
  create(context) {
    function inspect(node, rawValue) {
      if (typeof rawValue !== 'string' || rawValue.trim().length === 0) {
        return;
      }

      if (isTechnicalContext(node) || isUrlOrPath(rawValue)) {
        return;
      }

      for (const rule of GLOSSARY_RULES) {
        const match = rule.pattern.exec(rawValue);
        if (match) {
          const term = match[1] ?? match[0];
          context.report({
            node,
            messageId: rule.messageId,
            data: { term },
          });
        }
      }
    }

    return {
      JSXText(node) {
        inspect(node, node.value);
      },
      Literal(node) {
        if (typeof node.value === 'string') {
          inspect(node, node.value);
        }
      },
      TemplateElement(node) {
        inspect(node, node.value.cooked ?? node.value.raw);
      },
    };
  },
};
