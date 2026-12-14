import { registerHooks } from 'node:module';

const ASSET = /\.(jpe?g|png|gif|webp|avif|svg|ico|woff2?|mp4)$/i;

registerHooks({
  load(url, context, nextLoad) {
    const { pathname } = new URL(url);
    if (ASSET.test(pathname)) {
      return {
        format: 'module',
        source: `export default ${JSON.stringify(pathname)};`,
        shortCircuit: true,
      };
    }
    return nextLoad(url, context);
  },
});
