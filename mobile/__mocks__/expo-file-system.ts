// Jest mock for expo-file-system (picked up automatically because it sits next to node_modules).
// An in-memory file system covering the File / Directory / Paths surface the app uses.
const files = new Map<string, string>();
const dirs = new Set<string>();

const join = (parts: unknown[]) =>
  parts.map((p) => (typeof p === 'string' ? p : (p as { uri: string }).uri)).join('/').replace(/\/+/g, '/');

export class Directory {
  uri: string;
  constructor(...parts: unknown[]) { this.uri = join(parts); }
  get exists() { return dirs.has(this.uri); }
  create(opts: { intermediates?: boolean; idempotent?: boolean } = {}) {
    if (dirs.has(this.uri) && !opts.idempotent) throw new Error('Directory already exists');
    dirs.add(this.uri);
  }
}

export class File {
  uri: string;
  constructor(...parts: unknown[]) { this.uri = join(parts); }
  get exists() { return files.has(this.uri); }
  async text() {
    const v = files.get(this.uri);
    if (v === undefined) throw new Error('File does not exist');
    return v;
  }
  async write(content: string) { files.set(this.uri, content); }
  delete() {
    if (!files.has(this.uri)) throw new Error('File does not exist');
    files.delete(this.uri);
  }
}

export const Paths = { document: new Directory('file:///document'), cache: new Directory('file:///cache') };

/** Test helper: wipes the in-memory file system. */
export function __reset() { files.clear(); dirs.clear(); }
