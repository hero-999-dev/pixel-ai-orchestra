import { describe, expect, it } from 'vitest';
import { classifyShellCommand, PermissionEngine } from './engine.ts';
import { canTransition } from '../tasks/stateMachine.ts';
import { classifyFailure } from '../orchestration/classifyFailure.ts';
import { matchScope } from '../orchestration/executor.ts';

describe('PermissionEngine', () => {
  it('applies defaults', () => {
    const e = new PermissionEngine();
    expect(e.evaluate('read_file')).toBe('allow');
    expect(e.evaluate('git_push')).toBe('ask');
    expect(e.evaluate('git_force_push')).toBe('deny');
    expect(e.evaluate('drop_database')).toBe('deny');
  });

  it('more specific rules win, but a workspace-level deny is never relaxed', () => {
    const e = new PermissionEngine();
    e.addRule({ action: 'git_commit', policy: 'allow', scope: { agentId: 'coder' } });
    expect(e.evaluate('git_commit', { agentId: 'coder' })).toBe('allow');
    expect(e.evaluate('git_commit', { agentId: 'tester' })).toBe('ask');
    e.addRule({ action: 'git_force_push', policy: 'allow', scope: { agentId: 'coder' } });
    expect(e.evaluate('git_force_push', { agentId: 'coder' })).toBe('deny');
  });

  it('classifies destructive shell commands deterministically', () => {
    expect(classifyShellCommand('git push --force origin main')).toBe('git_force_push');
    expect(classifyShellCommand('git push origin main')).toBe('git_push');
    expect(classifyShellCommand('rm -rf node_modules')).toBe('destructive_shell');
    expect(classifyShellCommand('Remove-Item -Recurse -Force dist')).toBe('destructive_shell');
    expect(classifyShellCommand('npm install lodash')).toBe('install_dependency');
    expect(classifyShellCommand('psql -c "DROP TABLE users"')).toBe('drop_database');
    expect(classifyShellCommand('terraform apply')).toBe('deploy_production');
    expect(classifyShellCommand('npm test')).toBe('shell_command');
    const e = new PermissionEngine();
    expect(e.evaluateShell('rm -rf /').policy).toBe('deny');
  });
});

describe('task state machine', () => {
  it('allows only legal transitions', () => {
    expect(canTransition('queued', 'running')).toBe(true);
    expect(canTransition('running', 'testing')).toBe(true);
    expect(canTransition('testing', 'completed')).toBe(true);
    expect(canTransition('failed', 'queued')).toBe(true);
    expect(canTransition('completed', 'running')).toBe(false);
    expect(canTransition('cancelled', 'queued')).toBe(false);
  });
});

describe('classifyFailure', () => {
  it('detects infrastructure, reasoning, and code/test classes', () => {
    expect(classifyFailure('TypeError: fixture is not a function; open handle').failureClass).toBe('infrastructure');
    expect(classifyFailure('race condition in transaction boundary; design contradiction').failureClass).toBe('reasoning');
    expect(classifyFailure('AssertionError: expected 2 to equal 3').failureClass).toBe('code_or_test');
    expect(classifyFailure('').failureClass).toBe('unknown');
  });
});

describe('matchScope', () => {
  it('matches globs and prefixes', () => {
    expect(matchScope('tests/**', 'tests/a/b.test.ts')).toBe(true);
    expect(matchScope('**/*.test.ts', 'src/deep/x.test.ts')).toBe(true);
    expect(matchScope('src/auth/service.ts', 'src/auth/service.ts')).toBe(true);
    expect(matchScope('src/**', 'tests/x.ts')).toBe(false);
    expect(matchScope('**', 'anything/here.ts')).toBe(true);
  });
});
