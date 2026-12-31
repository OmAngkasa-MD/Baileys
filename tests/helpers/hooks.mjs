// Module-resolution hook: substitute lightweight stubs ONLY for packages/modules that are not installed
// (or that would drag in the whole protocol stack). When real dependencies are installed, bare packages
// resolve normally; heavy internal modules are stubbed only for the unit under test listed below.
import { fileURLToPath, pathToFileURL } from 'url';
import { dirname, join } from 'path';
const here = dirname(fileURLToPath(import.meta.url));
const stub = (name) => pathToFileURL(join(here, '..', 'stubs', name)).href;
const BARE = { ws: 'ws.mjs', 'lru-cache': 'lru-cache.mjs', 'async-mutex': 'async-mutex.mjs' };
// internal modules stubbed only when imported from these parents
const INTERNAL = [
    { parent: 'Socket/Client/websocket.js', spec: /Defaults\/index\.js$/, stub: 'defaults.mjs' },
    { parent: 'Utils/use-multi-file-auth-state.js', spec: /WAProto\/index\.js$/, stub: 'waproto.mjs' },
    { parent: 'Utils/use-multi-file-auth-state.js', spec: /auth-utils\.js$/, stub: 'auth-utils.mjs' },
    { parent: 'Utils/use-multi-file-auth-state.js', spec: /generics\.js$/, stub: 'generics.mjs' }
];
export async function resolve(specifier, context, next) {
    const parent = context.parentURL || '';
    for (const rule of INTERNAL) {
        if (parent.endsWith(rule.parent) && rule.spec.test(specifier)) {
            return { url: stub(rule.stub), shortCircuit: true };
        }
    }
    if (BARE[specifier]) {
        try {
            return await next(specifier, context);
        }
        catch {
            return { url: stub(BARE[specifier]), shortCircuit: true };
        }
    }
    return next(specifier, context);
}
