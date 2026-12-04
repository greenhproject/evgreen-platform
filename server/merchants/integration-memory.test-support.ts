import { getTableColumns, getTableName } from "drizzle-orm";
import { MySqlDialect } from "drizzle-orm/mysql-core";

type Row = Record<string, any>;
/** Test-only DB: SQL expressions evaluated against in-memory records; no driver, URL or socket. */
export class MemoryIntegrationDB {
  tables = new Map<string, Row[]>(); private queue = Promise.resolve();
  rows(table: any): Row[] { const name = getTableName(table); if (!this.tables.has(name)) this.tables.set(name, []); return this.tables.get(name)!; }
  seed(table: any, ...rows: Row[]) { this.rows(table).push(...structuredClone(rows)); }
  async transaction<T>(work: (db: this) => Promise<T>): Promise<T> {
    const before = this.queue; let unlock!: () => void; this.queue = new Promise(resolve => { unlock = resolve; }); await before;
    const snapshot = structuredClone(this.tables);
    try { return await work(this); } catch (error) { this.tables = snapshot; throw error; } finally { unlock(); }
  }
  private predicate(table: any, expression: any) {
    if (!expression) return (_r: Row) => true;
    const query = new MySqlDialect().sqlToQuery(expression);
    const columns = getTableColumns(table), names = Object.fromEntries(Object.entries(columns).map(([key, col]: [string, any]) => [col.name, key]));
    const tokens = query.sql.replace(/`[^`]+`\.`([^`]+)`/g, "$1").match(/\(|\)|>=|<=|<>|=|>|<|\?|\b(?:and|or|is|null|not)\b|[a-zA-Z_][a-zA-Z_0-9]*/gi) || [];
    return (row: Row) => {
      let pos = 0, param = 0;
      const atom = (): boolean => {
        if (tokens[pos] === "(") { pos++; const value = orExpr(); if (tokens[pos++] !== ")") throw new Error("Test SQL parenthesis"); return value; }
        const column = tokens[pos++], op = tokens[pos++]?.toLowerCase(), value = row[names[column] || column];
        if (op === "is") { const negated = tokens[pos]?.toLowerCase() === "not"; if (negated) pos++; pos++; return negated ? value != null : value == null; }
        if (tokens[pos++] !== "?") throw new Error(`Unsupported test SQL ${query.sql}`);
        const target = query.params[param++] as any;
        switch (op) { case "=": return value == target; case "<>": return value != target; case ">": return value > target; case "<": return value < target; case ">=": return value >= target; case "<=": return value <= target; default: throw new Error(`Unsupported test SQL operator ${op}`); }
      };
      const andExpr = (): boolean => { let result = atom(); while (tokens[pos]?.toLowerCase() === "and") { pos++; const other = atom(); result = result && other; } return result; };
      const orExpr = (): boolean => { let result = andExpr(); while (tokens[pos]?.toLowerCase() === "or") { pos++; const other = andExpr(); result = result || other; } return result; };
      return orExpr();
    };
  }
  select(projection?: Record<string, any>) {
    const db = this; let table: any, filter: any, max = Infinity, order: any;
    const builder: any = { from(t: any) { table = t; return builder; }, where(f: any) { filter = f; return builder; }, limit(n: number) { max = n; return builder; }, for(_mode: string) { return builder; }, orderBy(o: any) { order = o; return builder; },
      then(resolve: any, reject: any) { try {
        let rows = db.rows(table).filter(db.predicate(table, filter));
        if (order) { const col = order.queryChunks?.find((c: any) => c.name && c.table) || order; const prop = Object.entries(getTableColumns(table)).find(([, c]: [string, any]) => c.name === col.name)?.[0]; if (prop) rows = [...rows].sort((a, b) => b[prop] - a[prop]); }
        const result = rows.slice(0, max).map(r => projection ? Object.fromEntries(Object.entries(projection).map(([key, c]) => [key, r[Object.entries(getTableColumns(table)).find(([, col]: [string, any]) => col.name === c.name)?.[0] || key]])) : structuredClone(r));
        return Promise.resolve(result).then(resolve, reject);
      } catch (e) { return Promise.reject(e).then(resolve, reject); } },
    }; return builder;
  }
  insert(table: any) {
    const db = this; let input: Row, duplicate: Row | undefined;
    const builder: any = { values(value: Row) { input = value; return builder; }, onDuplicateKeyUpdate({ set }: { set: Row }) { duplicate = set; return builder; }, then(resolve: any, reject: any) {
      try { const rows = db.rows(table), primary = "merchantId" in input && !("id" in input) ? "merchantId" : "id", existing = rows.find(r => r[primary] === input[primary]);
        if (existing) { if (!duplicate) throw new Error("Duplicate in memory"); for (const [k, v] of Object.entries(duplicate)) if (!v?.queryChunks) existing[k] = structuredClone(v); }
        else {
          const defaults = Object.fromEntries(Object.entries(getTableColumns(table)).map(([k, col]: [string, any]) => [k, col.default ?? null]));
          rows.push({ ...defaults, ...structuredClone(input) });
        }
        return Promise.resolve([{ affectedRows: 1, insertId: 0 }]).then(resolve, reject);
      } catch (e) { return Promise.reject(e).then(resolve, reject); }
    } }; return builder;
  }
  update(table: any) {
    const db = this; let values: Row, filter: any;
    const builder: any = { set(v: Row) { values = v; return builder; }, where(f: any) { filter = f; return builder; }, then(resolve: any, reject: any) {
      try { let affectedRows = 0; for (const r of db.rows(table).filter(db.predicate(table, filter))) { Object.assign(r, structuredClone(values)); affectedRows++; } return Promise.resolve([{ affectedRows }]).then(resolve, reject); } catch (e) { return Promise.reject(e).then(resolve, reject); }
    } }; return builder;
  }
  delete(table: any) {
    const db = this; let filter: any, max = Infinity;
    const builder: any = { where(f: any) { filter = f; return builder; }, limit(n: number) { max = n; return builder; }, then(resolve: any, reject: any) {
      try { let affectedRows = 0; const predicate = db.predicate(table, filter), keep = db.rows(table).filter(r => { if (affectedRows < max && predicate(r)) { affectedRows++; return false; } return true; }); db.tables.set(getTableName(table), keep); return Promise.resolve([{ affectedRows }]).then(resolve, reject); } catch (e) { return Promise.reject(e).then(resolve, reject); }
    } }; return builder;
  }
}
