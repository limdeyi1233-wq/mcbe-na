const MOCKS = {
  '@minecraft/server': new URL('./mocks/server.mjs', import.meta.url).href,
  '@minecraft/server-ui': new URL('./mocks/server-ui.mjs', import.meta.url).href,
};

export async function resolve(specifier, context, nextResolve) {
  if (specifier in MOCKS) return { url: MOCKS[specifier], shortCircuit: true };
  return nextResolve(specifier, context);
}
