// Test-only resolve hook (Node >= 22.15): lets the tests import the TypeScript sources in src/ directly.
// The sources name their siblings by the file tsc emits (`export * from './portal.js'`); next to the .ts sources
// that file does not exist, so a relative `.js` import from a `.ts` module falls back to the sibling `.ts` file.
// Loaded with `--import` by `npm test` and by coverage.config.json ("nodeArgs").
import { registerHooks } from 'node:module';

registerHooks({
  resolve(specifier, context, nextResolve) {
    try {
      return nextResolve(specifier, context);
    } catch (err) {
      const fromTs = context.parentURL?.endsWith('.ts');
      if (err?.code !== 'ERR_MODULE_NOT_FOUND' || !fromTs || !/^\.{1,2}\/.*\.js$/.test(specifier)) throw err;
      return nextResolve(`${specifier.slice(0, -'.js'.length)}.ts`, context);
    }
  },
});
