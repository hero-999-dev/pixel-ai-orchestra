import { mkdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { EditApplier, Project, ProposedEdit } from '@orchestra/core';

/** Applies proposed edits inside the project root only; permission predicate decides each one. */
export class FsEditApplier implements EditApplier {
  async apply(project: Project, edits: ProposedEdit[], allowed: (e: ProposedEdit) => Promise<boolean>) {
    const applied: string[] = [];
    const rejected: string[] = [];
    const root = path.resolve(project.path);
    for (const e of edits) {
      const abs = path.resolve(root, e.path);
      if (!abs.startsWith(root + path.sep) && abs !== root) {
        rejected.push(e.path);
        continue;
      }
      if (!(await allowed(e))) {
        rejected.push(e.path);
        continue;
      }
      try {
        if (e.action === 'delete') await rm(abs, { force: true });
        else {
          await mkdir(path.dirname(abs), { recursive: true });
          await writeFile(abs, e.content, 'utf8');
        }
        applied.push(e.path.replace(/\\/g, '/'));
      } catch {
        rejected.push(e.path);
      }
    }
    return { applied, rejected };
  }
}
