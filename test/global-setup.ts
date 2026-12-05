import { execFileSync } from 'node:child_process';

// Build dist/ once before any test run; e2e tests spawn the built artifact (D-18).
export default function setup(): void {
  execFileSync('npm', ['run', 'build'], { stdio: 'inherit' });
}
