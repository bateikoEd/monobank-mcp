// scripts/package-policy.mjs (dev and CI only, not shipped)
//
// The single definition of what may ship in the npm tarball and inside the container image
// (D-04, D-16). pack-check applies it to the `npm pack --json` file list; container-check applies
// the same rules to the files inside the image. Pure data and one pure function: no side effects
// at import.

/** Paths that must be present. */
export const REQUIRED = [
  'package.json',
  'dist/index.js',
  'LICENSE',
  'README.md',
  'SECURITY.md',
  'CHANGELOG.md',
];

/** Anchored patterns for every path that may be present. server.json is deliberately absent. */
export const ALLOW = [
  /^package\.json$/,
  /^dist\/.+\.js$/,
  /^dist\/.+\.js\.map$/,
  /^LICENSE$/,
  /^README\.md$/,
  /^README\.uk\.md$/,
  /^SECURITY\.md$/,
  /^CHANGELOG\.md$/,
];

/** Patterns that are never allowed, checked before ALLOW. */
export const DENY = [
  /^src\//,
  /^test\//,
  /^scripts\//,
  /^\.planning\//,
  /^\.claude\//,
  /^\.github\//,
  /(^|\/)\.env/,
  /\.tgz$/,
  /tsconfig/,
];

/** Returns the human-readable problems for a list of tarball-relative paths (empty when fine). */
export function policyProblems(paths) {
  const problems = [];
  for (const required of REQUIRED) {
    if (!paths.includes(required)) problems.push(`missing required path ${required}`);
  }
  for (const path of paths) {
    if (DENY.some((rule) => rule.test(path))) problems.push(`denied path ${path}`);
    else if (!ALLOW.some((rule) => rule.test(path))) problems.push(`path not allowed ${path}`);
  }
  return problems;
}
