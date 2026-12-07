// A webpack loader for server code. Vercel only gets the files that Next's tracer lists (*.nft.json). The tracer tries
// to work out the values of variables, mixes up ones with the same name, and stops the build when one of them is a big
// number such as 10n ("Cannot mix BigInt and other types"). Written as BigInt("10"), the same value, it leaves them
// alone. It reads each file before bundling and the bundles after, so this runs on every file, node_modules included.
import ts from 'typescript';

/** @param {string} code plain JavaScript */
export default function spellOutBigInts(code) {
  if (!/[\da-f]n\b/i.test(code)) return code;
  const file = ts.createSourceFile('module.js', code, ts.ScriptTarget.Latest, false, ts.ScriptKind.JS);
  let out = '';
  let from = 0;
  /** @param {ts.Node} node */
  const visit = (node) => {
    if (node.kind === ts.SyntaxKind.BigIntLiteral) {
      const start = node.getStart(file);
      out += `${code.slice(from, start)}BigInt("${code.slice(start, node.end - 1).replaceAll('_', '')}")`;
      from = node.end;
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return out + code.slice(from);
}
