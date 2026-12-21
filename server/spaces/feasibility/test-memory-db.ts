import { SQL, getTableColumns, getTableName } from "drizzle-orm";
import { MySqlDialect } from "drizzle-orm/mysql-core";
import {
  spaceFeasibilityRequests,
  spaceFeasibilityDocuments,
} from "../../../drizzle/space-feasibility-schema";

/** Test-only DB double: no driver, connection string, network or SQL execution. */
export class MemoryFeasibilityDb {
  rows = new Map<string, any[]>();
  writes: { table: string; values: any; where: string }[] = [];
  private queue: Promise<unknown> = Promise.resolve();
  private dialect = new MySqlDialect();
  table(table: any): any[] {
    const name = getTableName(table);
    if (!this.rows.has(name)) this.rows.set(name, []);
    return this.rows.get(name)!;
  }
  private evaluate(expression: any, row: any, table: any): any {
    if (!(expression instanceof SQL)) return expression;
    const rendered = this.dialect.sqlToQuery(expression);
    const columns = getTableColumns(table);
    const names = Object.fromEntries(
      Object.entries(columns).map(([key, column]: any) => [column.name, key])
    );
    let p = 0;
    const js = rendered.sql
      .replace(
        /`[^`]+`\.`([^`]+)`/g,
        (_, name) => `row[${JSON.stringify(names[name] ?? name)}]`
      )
      .replace(/\?/g, () => `params[${p++}]`)
      .replace(/\bCOALESCE\(([^,]+),\s*([^)]+)\)/gi, "($1 ?? $2)")
      .replace(/\bis null\b/gi, "== null")
      .replace(/\band\b/gi, "&&")
      .replace(/\bor\b/gi, "||")
      .replace(/(?<![<>=!])=(?!=)/g, "===");
    const params = rendered.params.map((value: any) =>
      typeof value === "string" &&
      /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}/.test(value)
        ? new Date(value.replace(" ", "T") + "Z")
        : value
    );
    return Function("row", "params", `return (${js});`)(row, params);
  }
  select(selection?: Record<string, any>) {
    const db = this;
    let table: any;
    let condition: any;
    let maximum = Infinity;
    let order: any[] = [];
    const query: any = {
      from(value: any) {
        table = value;
        return query;
      },
      where(value: any) {
        condition = value;
        return query;
      },
      limit(value: number) {
        maximum = value;
        return query;
      },
      for() {
        return query;
      },
      orderBy(...value: any[]) {
        order = value;
        return query;
      },
      then(resolve: any, reject: any) {
        try {
          let rows = db
            .table(table)
            .filter(row => !condition || db.evaluate(condition, row, table));
          if (order.length)
            rows = [...rows].sort((a, b) => {
              for (const item of order) {
                const column =
                  item instanceof SQL
                    ? item.queryChunks.find((chunk: any) => chunk?.name)
                    : item;
                if (!column) continue;
                const key =
                  Object.entries(getTableColumns(table)).find(
                    ([, c]) => c === column
                  )?.[0] ?? column.name;
                const descending =
                  item instanceof SQL &&
                  db.dialect.sqlToQuery(item).sql.endsWith("desc");
                if (a[key] < b[key]) return descending ? 1 : -1;
                if (a[key] > b[key]) return descending ? -1 : 1;
              }
              return 0;
            });
          rows = rows.slice(0, maximum).map(row =>
            selection
              ? Object.fromEntries(
                  Object.entries(selection).map(([key, column]) => {
                    const columnKey =
                      Object.entries(getTableColumns(table)).find(
                        ([, c]) => c === column
                      )?.[0] ?? key;
                    return [key, row[columnKey]];
                  })
                )
              : { ...row }
          );
          return Promise.resolve(rows).then(resolve, reject);
        } catch (error) {
          return Promise.reject(error).then(resolve, reject);
        }
      },
    };
    return query;
  }
  insert(table: any) {
    const db = this;
    return {
      values(values: any) {
        let duplicate = false;
        const query: any = {
          onDuplicateKeyUpdate() {
            duplicate = true;
            return query;
          },
          then(resolve: any, reject: any) {
            try {
              const rows = db.table(table);
              if (
                table === spaceFeasibilityRequests &&
                rows.some(row => row.submissionId === values.submissionId)
              ) {
                if (!duplicate) throw new Error("duplicate request");
                return Promise.resolve([{ affectedRows: 0 }]).then(
                  resolve,
                  reject
                );
              }
              const now = new Date();
              const defaults =
                table === spaceFeasibilityRequests
                  ? {
                      applicantType: null,
                      requirementsVersion: 1,
                      status: "PENDIENTE",
                      emailStatus: "PENDIENTE",
                      emailAttempts: 0,
                      emailGeneration: 1,
                      emailProviderId: null,
                      emailSentAt: null,
                      emailFirstAttemptAt: null,
                      nextAttemptAt: null,
                      sendingClaimAt: null,
                      sendingClaimId: null,
                      emailErrorCode: null,
                      revokedAt: null,
                      privacyConsentAt: null,
                      submittedAt: null,
                      createdAt: now,
                      updatedAt: now,
                    }
                  : table === spaceFeasibilityDocuments
                    ? {
                        isCurrent: 1,
                        reviewStatus: "RECIBIDO",
                        reviewNote: null,
                        reviewedAt: null,
                        reviewedBy: null,
                        reviewHistory: null,
                        uploadedAt: now,
                      }
                    : {};
              const id = Math.max(0, ...rows.map(row => row.id)) + 1;
              rows.push({ ...defaults, id, ...values });
              return Promise.resolve([{ affectedRows: 1, insertId: id }]).then(
                resolve,
                reject
              );
            } catch (error) {
              return Promise.reject(error).then(resolve, reject);
            }
          },
        };
        return query;
      },
    };
  }
  update(table: any) {
    const db = this;
    return {
      set(values: any) {
        return {
          async where(condition: any) {
            db.writes.push({
              table: getTableName(table),
              values,
              where: db.dialect.sqlToQuery(condition).sql,
            });
            let count = 0;
            for (const row of db.table(table)) {
              if (db.evaluate(condition, row, table)) {
                const changes = Object.fromEntries(
                  Object.entries(values).map(([key, value]) => [
                    key,
                    db.evaluate(value, row, table),
                  ])
                );
                Object.assign(row, changes);
                count++;
              }
            }
            return [{ affectedRows: count }];
          },
        };
      },
    };
  }
  async transaction<T>(callback: (tx: this) => Promise<T>): Promise<T> {
    const work = this.queue.then(async () => {
      const snapshot = structuredClone(this.rows);
      try {
        return await callback(this);
      } catch (error) {
        this.rows = snapshot;
        throw error;
      }
    });
    this.queue = work.catch(() => undefined);
    return work;
  }
}
