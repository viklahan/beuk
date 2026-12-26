import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const HOUSE_EDITOR_DIR = path.resolve(process.cwd(), 'studio', 'src', 'houseEditor');

function walkTsFiles(dir: string): string[] {
  const out: string[] = [];
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) out.push(...walkTsFiles(full));
    else if (/\.(ts|tsx|js|mjs|css)$/.test(ent.name)) out.push(full);
  }
  return out;
}

describe('aris-isolation guard for studio/src/houseEditor', () => {
  it('never contains the forbidden substring in any case, comments included', () => {
    const files = walkTsFiles(HOUSE_EDITOR_DIR);
    assert.ok(files.length >= 6, 'expected houseEditor source files');

    const forbidden = new RegExp(['a', 'r', 'i', 's'].join(''), 'i');
    for (const file of files) {
      const content = fs.readFileSync(file, 'utf8');
      const match = forbidden.exec(content);
      assert.equal(
        match,
        null,
        `Forbidden name match found in ${path.relative(process.cwd(), file)}: ${match?.[0]}`,
      );
    }
  });

  it('never constructs dynamic ared.* string keys and never imports from BYOK', () => {
    const files = walkTsFiles(HOUSE_EDITOR_DIR);
    for (const file of files) {
      const content = fs.readFileSync(file, 'utf8');
      assert.equal(
        /t\(\s*['"`]ared\.[^'"`]*['"`]\s*\+/.test(content),
        false,
        `Dynamic ared.* key construction found in ${file}`,
      );
      assert.equal(
        /['"`][^'"`]*\/api\/a[r]is/.test(content),
        false,
        `BYOK API reference found in ${file}`,
      );
    }
  });
});
