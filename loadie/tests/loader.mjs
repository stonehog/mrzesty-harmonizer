export async function resolve(specifier, context, nextResolve) {
  const stripped = specifier.replace(/\?v=[^&]+$/, "");
  return nextResolve(stripped, context);
}
