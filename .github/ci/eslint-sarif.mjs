import { relative, sep } from 'node:path';
import { ESLint } from 'eslint';

export default function formatSarif(files, { cwd, rulesMeta }) {
  const rules = new Map();
  const results = [];
  for (const { filePath, messages } of files) {
    const uri = relative(cwd, filePath).split(sep).map(encodeURIComponent).join('/');
    for (const { ruleId, message, severity, line, column } of messages) {
      const id = ruleId ?? 'eslint-diagnostic';
      const docs = rulesMeta[id]?.docs;
      rules.set(id, { id, shortDescription: { text: docs?.description ?? id }, helpUri: docs?.url });
      results.push({
        ruleId: id,
        level: severity === 2 ? 'error' : 'warning',
        message: { text: message },
        locations: [{
          physicalLocation: {
            artifactLocation: { uri },
            region: { startLine: line ?? 1, startColumn: column ?? 1 },
          },
        }],
      });
    }
  }

  return JSON.stringify({
    version: '2.1.0',
    runs: [{
      tool: { driver: { name: 'ESLint', version: ESLint.version, rules: [...rules.values()] } },
      results,
    }],
  });
}
