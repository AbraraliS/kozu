// Where encrypted rows live. The vault logic talks to this interface only, so tests can use the
// in-memory version and the app uses SQLite (src/lib/db.ts).
export type Row = { id: string; updatedAt: number; deleted: 0 | 1; dirty: 0 | 1; blob: string };

export interface Store {
  getMeta<T = any>(key: string): Promise<T | null>;
  setMeta(key: string, value: unknown): Promise<void>;
  delMeta(key: string): Promise<void>;
  get(id: string): Promise<Row | null>;
  put(row: Row): Promise<void>;
  putMany(rows: Row[]): Promise<void>;
  all(): Promise<Row[]>;
  /** Live records without photos: all that unlocking needs. Photos are read one by one when shown. */
  records(): Promise<Row[]>;
  dirty(): Promise<Row[]>;
  markClean(id: string, updatedAt: number): Promise<void>;
  wipe(): Promise<void>;
}

export function memoryStore(): Store {
  const meta = new Map<string, string>();
  const rows = new Map<string, Row>();
  return {
    async getMeta(k) {
      const v = meta.get(k);
      return v == null ? null : JSON.parse(v);
    },
    async setMeta(k, v) {
      meta.set(k, JSON.stringify(v));
    },
    async delMeta(k) {
      meta.delete(k);
    },
    async get(id) {
      const r = rows.get(id);
      return r ? { ...r } : null;
    },
    async put(r) {
      rows.set(r.id, { ...r });
    },
    async putMany(list) {
      for (const r of list) rows.set(r.id, { ...r });
    },
    async all() {
      return [...rows.values()].map((r) => ({ ...r }));
    },
    async records() {
      return [...rows.values()].filter((r) => !r.deleted && !r.id.startsWith("p_")).map((r) => ({ ...r }));
    },
    async dirty() {
      return [...rows.values()].filter((r) => r.dirty).map((r) => ({ ...r }));
    },
    async markClean(id, updatedAt) {
      const r = rows.get(id);
      if (r && r.updatedAt === updatedAt) r.dirty = 0;
    },
    async wipe() {
      meta.clear();
      rows.clear();
    },
  };
}
