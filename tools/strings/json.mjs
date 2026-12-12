/* Beuk interface strings — how a source file is written to disk.
   Two-space JSON, one member per line, so a string's edit is a one-line
   diff. Inside "html" (the layout) a line of keys stays on one row, so a
   layout's "lines" read like the HTML they describe, a frame's text keeps
   one row per HTML line, and anything else short sits on one line. Ends
   with a newline. */
export function stringify(value) {
  return write(value, '', false, null) + '\n';
}

function oneLine(v) {
  if (Array.isArray(v)) return '[' + v.map(oneLine).join(', ') + ']';
  if (v && typeof v === 'object') return '{' + Object.keys(v).map((k) => JSON.stringify(k) + ': ' + oneLine(v[k])).join(', ') + '}';
  return JSON.stringify(v);
}

function write(v, ind, compact, key) {
  if (!v || typeof v !== 'object') return JSON.stringify(v);
  const isArr = Array.isArray(v);
  const keys = isArr ? null : Object.keys(v);
  if (isArr ? v.length === 0 : keys.length === 0) return isArr ? '[]' : '{}';
  const frameText = compact && (key === 'before' || key === 'after');
  if (!frameText) {
    if (isArr && v.every((x) => typeof x === 'string') && (compact || oneLine(v).length <= 160)) return oneLine(v);
    if (compact && oneLine(v).length <= 100) return oneLine(v);
  }
  const inner = ind + '  ';
  if (isArr) return '[\n' + v.map((x) => inner + write(x, inner, compact, null)).join(',\n') + '\n' + ind + ']';
  return '{\n' + keys.map((k) => inner + JSON.stringify(k) + ': ' + write(v[k], inner, compact || k === 'html', k)).join(',\n') + '\n' + ind + '}';
}
