const HEX_COLOR_PATTERN = /#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})\b/g;

function braceDelta(line) {
  const opens = line.match(/\{/g)?.length ?? 0;
  const closes = line.match(/\}/g)?.length ?? 0;
  return opens - closes;
}

/**
 * Converts the `@theme inline` bridge into JavaScript statements containing any
 * literal hex colors it finds. The local `no-literal-hex` rule then reports them
 * with the original line number. Values in `:root` stay exempt because raw token
 * values are allowed there.
 */
export const cssThemeHexProcessor = {
  meta: {
    name: 'css-theme-hex',
    version: '1.0.0',
  },
  preprocess(text) {
    let insideTheme = false;
    let depth = 0;

    const lines = text.split(/\r?\n/).map((line) => {
      if (!insideTheme && /@theme\s+inline\s*\{/.test(line)) {
        insideTheme = true;
        depth = braceDelta(line);
        return ';';
      }

      if (!insideTheme) {
        return ';';
      }

      depth += braceDelta(line);
      const hexColors = line.match(HEX_COLOR_PATTERN) ?? [];
      if (depth <= 0) {
        insideTheme = false;
      }

      return hexColors.length > 0
        ? hexColors.map((hexColor) => `${JSON.stringify(hexColor)};`).join(' ')
        : ';';
    });

    return [lines.join('\n')];
  },
  postprocess(messages) {
    return messages.flat();
  },
  supportsAutofix: false,
};
