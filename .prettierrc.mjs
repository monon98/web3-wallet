import { builtinModules } from 'node:module';

// Node 22 的 builtinModules 未列出 node:test；显式补齐以保证本地与 CI 排序一致。
const stableBuiltinModules = [
  ...new Set([...builtinModules, 'node:test', 'node:test/reporters'])
];
const builtinModulesPattern = `^(?:node:)?(?:${stableBuiltinModules.join('|')})$`;

/**
 * @type {import('prettier').Options}
 */
export default {
  printWidth: 80,
  tabWidth: 2,
  useTabs: false,
  semi: true,
  singleQuote: true,
  trailingComma: 'none',
  bracketSpacing: true,
  bracketSameLine: true,
  plugins: ['@ianvs/prettier-plugin-sort-imports'],
  importOrder: [
    builtinModulesPattern, // Node.js built-in modules（含 Node 22 漏列的 node:test）
    '<THIRD_PARTY_MODULES>', // Imports not matched by other special words or groups.
    '', // Empty line
    '^@plasmo/(.*)$',
    '',
    '^@plasmohq/(.*)$',
    '',
    '^~(.*)$',
    '',
    '^[./]'
  ]
};
