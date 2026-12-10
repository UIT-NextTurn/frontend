const HEX_COLOR_SOURCE = '#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})\\b';

function createHexColorPattern(flags = '') {
  return new RegExp(HEX_COLOR_SOURCE, flags);
}

export function findLiteralHex(value) {
  const match = createHexColorPattern().exec(value);
  return match ? match[0] : null;
}

export function findLiteralHexColors(value) {
  return value.match(createHexColorPattern('g')) ?? [];
}
