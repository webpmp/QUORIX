import { registerHooks } from 'node:module';

const ASSET_EXT_RE = /\.(jpg|jpeg|png|svg|webp|gif)$/i;

registerHooks({
  load(url, context, nextLoad) {
    if (ASSET_EXT_RE.test(url)) {
      return {
        format: 'module',
        shortCircuit: true,
        source: 'export default "test-asset-stub";',
      };
    }
    return nextLoad(url, context);
  },
});
