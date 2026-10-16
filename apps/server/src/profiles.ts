import type { EditGuardMode } from '@orchestra/runtime';

/**
 * Profiles: separate workspaces inside one Orchestra. Each profile has its own
 * projects, canvas layout, mind map and settings (edit guard, bypass). Projects
 * themselves stay in the projects table; a profile lists the ids it shows.
 */
export interface Profile {
  id: string;
  name: string;
  createdAt: number;
  projectIds: string[];
  editGuard: EditGuardMode;
  bypassPermissions: boolean;
}
export interface ProfilesData {
  active: string;
  list: Profile[];
}
/** A mind-map node that was sent to an agent: which task carries it. */
export interface MindmapLink {
  projectId: string;
  mode: 'solo' | 'orchestra';
  workflow?: string;
  agentId?: string;
  startedAt: number;
  taskId?: string;
  error?: string;
}

export interface Kv {
  getJson<T>(key: string): T | undefined;
  setJson(key: string, value: unknown): void;
}

const KEY = 'profiles';
export const layoutKey = (profileId: string) => `layout:${profileId}`;
export const mindmapKey = (profileId: string) => `mindmap:${profileId}`;
export const linksKey = (profileId: string) => `mindmapLinks:${profileId}`;
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

export class ProfileStore {
  private data: ProfilesData;

  /** `seed` describes the workspace as it was before profiles existed; it becomes the first profile. */
  constructor(
    private readonly kv: Kv,
    seed: { name: string; projectIds: string[]; editGuard: EditGuardMode; bypassPermissions: boolean },
    private readonly now: () => number = () => Date.now(),
  ) {
    const saved = kv.getJson<ProfilesData>(KEY);
    if (saved?.list?.length) {
      this.data = { active: saved.list.some((p) => p.id === saved.active) ? saved.active : saved.list[0]!.id, list: saved.list };
      return;
    }
    const first: Profile = { id: slug(seed.name) || 'default', name: seed.name.trim() || 'Default', createdAt: this.now(), projectIds: [...new Set(seed.projectIds)], editGuard: seed.editGuard, bypassPermissions: seed.bypassPermissions };
    this.data = { active: first.id, list: [first] };
    const oldLayout = kv.getJson(layoutKey(first.id)) ?? kv.getJson('layout');
    if (oldLayout) kv.setJson(layoutKey(first.id), oldLayout);
    this.save();
  }

  get active(): Profile {
    return this.get(this.data.active);
  }
  list(): Profile[] {
    return this.data.list;
  }
  get(id: string): Profile {
    const p = this.data.list.find((x) => x.id === id);
    if (!p) throw new Error(`unknown profile ${id}`);
    return p;
  }
  /** Profiles that show this project. */
  profilesOf(projectId: string): string[] {
    return this.data.list.filter((p) => p.projectIds.includes(projectId)).map((p) => p.id);
  }

  create(name: string): Profile {
    const clean = String(name ?? '').trim();
    if (!clean) throw new Error('profile name is empty');
    if (this.data.list.some((p) => p.name.toLowerCase() === clean.toLowerCase())) throw new Error(`a profile named "${clean}" already exists`);
    const base = slug(clean) || 'profile';
    let id = base;
    for (let i = 2; this.data.list.some((p) => p.id === id); i++) id = `${base}-${i}`;
    const p: Profile = { id, name: clean, createdAt: this.now(), projectIds: [], editGuard: 'queue', bypassPermissions: false };
    this.data.list = [...this.data.list, p];
    this.save();
    return p;
  }

  activate(id: string): Profile {
    const p = this.get(id);
    this.data.active = p.id;
    this.save();
    return p;
  }

  rename(id: string, name: string): Profile {
    const clean = String(name ?? '').trim();
    if (!clean) throw new Error('profile name is empty');
    if (this.data.list.some((p) => p.id !== id && p.name.toLowerCase() === clean.toLowerCase())) throw new Error(`a profile named "${clean}" already exists`);
    return this.patch(id, { name: clean });
  }

  /** Removes a profile that is not active. Returns the projects no other profile shows. */
  remove(id: string): { orphans: string[] } {
    const p = this.get(id);
    if (p.id === this.data.active) throw new Error('switch to another profile before deleting this one');
    this.data.list = this.data.list.filter((x) => x.id !== id);
    this.save();
    for (const key of [layoutKey(id), mindmapKey(id), linksKey(id)]) if (this.kv.getJson(key) !== undefined) this.kv.setJson(key, null);
    return { orphans: p.projectIds.filter((pid) => this.profilesOf(pid).length === 0) };
  }

  addProject(projectId: string, profileId = this.data.active) {
    const p = this.get(profileId);
    if (!p.projectIds.includes(projectId)) this.patch(profileId, { projectIds: [...p.projectIds, projectId] });
  }

  /** Takes the project off the profile. True when no profile shows it any more. */
  removeProject(projectId: string, profileId = this.data.active): boolean {
    const p = this.get(profileId);
    this.patch(profileId, { projectIds: p.projectIds.filter((x) => x !== projectId) });
    return this.profilesOf(projectId).length === 0;
  }

  setSettings(patch: Partial<Pick<Profile, 'editGuard' | 'bypassPermissions'>>, profileId = this.data.active): Profile {
    return this.patch(profileId, patch);
  }

  links(profileId = this.data.active): Record<string, MindmapLink> {
    return this.kv.getJson<Record<string, MindmapLink>>(linksKey(profileId)) ?? {};
  }
  setLink(profileId: string, nodeId: string, link: MindmapLink) {
    this.kv.setJson(linksKey(profileId), { ...this.links(profileId), [nodeId]: link });
  }
  patchLink(profileId: string, nodeId: string, patch: Partial<MindmapLink>) {
    const all = this.links(profileId);
    if (!all[nodeId]) return;
    this.kv.setJson(linksKey(profileId), { ...all, [nodeId]: { ...all[nodeId], ...patch } });
  }

  private patch(id: string, patch: Partial<Profile>): Profile {
    const next = { ...this.get(id), ...patch };
    this.data.list = this.data.list.map((p) => (p.id === id ? next : p));
    this.save();
    return next;
  }
  private save() {
    this.kv.setJson(KEY, this.data);
  }
}
