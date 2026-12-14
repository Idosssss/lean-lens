/**
 * A repository's Lean files as folders, shared by the file list in the browser (small repositories)
 * and the /api/files route (large ones, where only the folders opened are sent).
 */

export interface FinderFile {
  path: string;
  kb: number;
  verified: boolean;
}

/** A folder as one row: its label (Mathlib/Data/Nat when the folders between hold nothing else). */
export interface FolderRow {
  label: string;
  path: string;
  count: number;
  kb: number;
}

/** What one folder holds: its folders, then its files. */
export interface Level {
  dirs: FolderRow[];
  files: FinderFile[];
}

interface Dir {
  name: string;
  path: string;
  dirs: Map<string, Dir>;
  files: FinderFile[];
  count: number;
  kb: number;
}

export function buildDirs(files: FinderFile[]): Dir {
  const root: Dir = { name: "", path: "", dirs: new Map(), files: [], count: 0, kb: 0 };
  for (const f of files) {
    const parts = f.path.split("/");
    let cur = root;
    cur.count++;
    cur.kb += f.kb;
    for (let i = 0; i < parts.length - 1; i++) {
      let next = cur.dirs.get(parts[i]);
      if (!next) {
        next = { name: parts[i], path: parts.slice(0, i + 1).join("/"), dirs: new Map(), files: [], count: 0, kb: 0 };
        cur.dirs.set(parts[i], next);
      }
      cur = next;
      cur.count++;
      cur.kb += f.kb;
    }
    cur.files.push(f);
  }
  return root;
}

const byName = (a: string, b: string) => a.localeCompare(b, "en", { numeric: true });
const fileName = (p: string) => p.slice(p.lastIndexOf("/") + 1);

/** A folder that holds one folder and nothing else is shown as one row: Mathlib/Data/Nat, not three. */
function collapse(d: Dir): { dir: Dir; label: string } {
  let dir = d;
  let label = d.name;
  while (dir.files.length === 0 && dir.dirs.size === 1) {
    dir = [...dir.dirs.values()][0];
    label += `/${dir.name}`;
  }
  return { dir, label };
}

/** The contents of the folder at `path` ("" for the top), or null if there is none. */
export function levelOf(root: Dir, path: string): Level | null {
  let d: Dir | undefined = root;
  if (path) for (const part of path.split("/")) d = d?.dirs.get(part);
  if (!d) return null;
  return {
    dirs: [...d.dirs.values()]
      .map((sub) => {
        const { dir, label } = collapse(sub);
        return { label, path: dir.path, count: dir.count, kb: dir.kb };
      })
      .sort((a, b) => byName(a.label, b.label)),
    files: [...d.files].sort((a, b) => byName(fileName(a.path), fileName(b.path))),
  };
}

/** The folder to open on arrival: the only one, when everything sits in one folder. */
export function soleFolder(top: Level): string | null {
  return top.files.length === 0 && top.dirs.length === 1 ? top.dirs[0].path : null;
}

/** Files whose path contains every word typed, the first `limit` of them. */
export function searchFiles(files: FinderFile[], q: string, limit: number): { matches: FinderFile[]; total: number } {
  const terms = q.toLowerCase().split(/\s+/).filter(Boolean);
  if (!terms.length) return { matches: files.slice(0, limit), total: files.length };
  const matches: FinderFile[] = [];
  let total = 0;
  for (const f of files) {
    const p = f.path.toLowerCase();
    if (terms.every((t) => p.includes(t))) {
      total++;
      if (matches.length < limit) matches.push(f);
    }
  }
  return { matches, total };
}

/** Above this many files the list is sent folder by folder, as folders are opened. */
export const REMOTE_FILE_LIMIT = 4000;
