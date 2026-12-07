// Vercel only gets the files that Next's tracer lists (*.nft.json). The tracer tries to work out the values of
// variables, mixes up ones with the same short name, and stops the build when one of them is a big number such as 10n
// ("Cannot mix BigInt and other types"). Written as BigInt("10"), which is the same value, it leaves them alone.
import ts from 'typescript';

export function spellOutBigInts(code: string): string {
  if (!/[\da-f]n\b/i.test(code)) return code;
  const file = ts.createSourceFile('chunk.js', code, ts.ScriptTarget.Latest, false, ts.ScriptKind.JS);
  let out = '';
  let from = 0;
  const visit = (node: ts.Node) => {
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

/** Runs on the finished server files, after they are minified. */
export class SpellOutBigInts {
  // webpack's own types are not installed: Next brings its own copy of webpack.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  apply(compiler: any) {
    const { Compilation, sources } = compiler.webpack;
    compiler.hooks.compilation.tap('SpellOutBigInts', (compilation: any) => {
      compilation.hooks.processAssets.tap(
        { name: 'SpellOutBigInts', stage: Compilation.PROCESS_ASSETS_STAGE_SUMMARIZE },
        (assets: Record<string, { source(): string | Buffer }>) => {
          for (const [name, asset] of Object.entries(assets)) {
            if (!name.endsWith('.js')) continue;
            const before = asset.source().toString();
            const after = spellOutBigInts(before);
            if (after !== before) compilation.updateAsset(name, new sources.RawSource(after));
          }
        },
      );
    });
  }
}
