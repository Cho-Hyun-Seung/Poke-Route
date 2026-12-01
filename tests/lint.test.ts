import { ESLint } from 'eslint';
import { describe, expect, it } from 'vitest';

describe('core lint rules', () => {
  it('core에서 Math.random·Date.now·phaser를 쓰면 실패', async () => {
    const eslint = new ESLint();
    const code = "import Phaser from 'phaser';\nexport const a = Math.random() + Date.now();\nexport const p = Phaser;\n";
    const [r] = await eslint.lintText(code, { filePath: 'src/core/__probe.ts' });
    const rules = (r?.messages ?? []).map((m) => m.ruleId);
    expect(rules).toContain('no-restricted-properties');
    expect(rules).toContain('no-restricted-imports');
  });
});
