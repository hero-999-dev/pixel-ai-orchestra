import { describe, expect, it } from 'vitest';
import { ProfileStore, layoutKey, linksKey, mindmapKey, type Kv } from './profiles.ts';

function memKv(init: Record<string, unknown> = {}): Kv & { data: Record<string, unknown> } {
  const data: Record<string, unknown> = { ...init };
  return {
    data,
    getJson: <T>(key: string) => (key in data ? (JSON.parse(JSON.stringify(data[key])) as T) : undefined),
    setJson: (key: string, value: unknown) => {
      data[key] = JSON.parse(JSON.stringify(value));
    },
  };
}
const seed = { name: 'Nebula', projectIds: ['nebula'], editGuard: 'warn' as const, bypassPermissions: true };

describe('ProfileStore', () => {
  it('turns the workspace that existed before profiles into the first profile, layout included', () => {
    const kv = memKv({ layout: { nodes: [{ id: 'a' }], links: [] } });
    const store = new ProfileStore(kv, seed);
    expect(store.active).toMatchObject({ id: 'nebula', name: 'Nebula', projectIds: ['nebula'], editGuard: 'warn', bypassPermissions: true });
    expect(kv.data[layoutKey('nebula')]).toEqual({ nodes: [{ id: 'a' }], links: [] });
    // a second start reads the saved profiles and ignores the seed
    const again = new ProfileStore(kv, { ...seed, name: 'Other', projectIds: [] });
    expect(again.list().map((p) => p.name)).toEqual(['Nebula']);
    expect(again.active.projectIds).toEqual(['nebula']);
  });

  it('creates profiles with their own projects and default settings', () => {
    const store = new ProfileStore(memKv(), seed);
    const plan = store.create('Yeni Plan');
    expect(plan).toMatchObject({ id: 'yeni-plan', projectIds: [], editGuard: 'queue', bypassPermissions: false });
    expect(() => store.create('yeni plan')).toThrow(/already exists/);
    expect(() => store.create('  ')).toThrow(/empty/);
    store.activate(plan.id);
    store.addProject('shop');
    store.setSettings({ bypassPermissions: true });
    expect(store.get('nebula')).toMatchObject({ projectIds: ['nebula'], bypassPermissions: true, editGuard: 'warn' });
    expect(store.get('yeni-plan')).toMatchObject({ projectIds: ['shop'], bypassPermissions: true, editGuard: 'queue' });
  });

  it('keeps ids unique when names slug the same', () => {
    const store = new ProfileStore(memKv(), seed);
    expect(store.create('Plan!').id).toBe('plan');
    expect(store.create('Plan?').id).toBe('plan-2');
  });

  it('forgets a project only when no profile shows it', () => {
    const store = new ProfileStore(memKv(), seed);
    const b = store.create('B');
    store.addProject('nebula', b.id);
    expect(store.removeProject('nebula')).toBe(false);
    expect(store.profilesOf('nebula')).toEqual(['b']);
    expect(store.removeProject('nebula', b.id)).toBe(true);
  });

  it('refuses to delete the active profile and returns orphaned projects', () => {
    const kv = memKv();
    const store = new ProfileStore(kv, seed);
    const b = store.create('B');
    store.addProject('shop', b.id);
    store.addProject('nebula', b.id);
    kv.setJson(mindmapKey(b.id), { nodes: [{ id: 'g' }] });
    expect(() => store.remove('nebula')).toThrow(/switch to another profile/);
    expect(store.remove(b.id)).toEqual({ orphans: ['shop'] });
    expect(kv.data[mindmapKey(b.id)]).toBeNull();
    expect(store.list().map((p) => p.id)).toEqual(['nebula']);
  });

  it('stores mind-map links per profile and fills in the task id later', () => {
    const kv = memKv();
    const store = new ProfileStore(kv, seed);
    store.setLink('nebula', 'n1', { projectId: 'nebula', mode: 'orchestra', workflow: 'build_test_report', startedAt: 1 });
    store.patchLink('nebula', 'n1', { taskId: 't1' });
    store.patchLink('nebula', 'missing', { taskId: 't2' });
    expect(store.links()).toEqual({ n1: { projectId: 'nebula', mode: 'orchestra', workflow: 'build_test_report', startedAt: 1, taskId: 't1' } });
    expect(kv.data[linksKey('nebula')]).toBeDefined();
    store.create('B');
    expect(store.links('b')).toEqual({});
  });
});
