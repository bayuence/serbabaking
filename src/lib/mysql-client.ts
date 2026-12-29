type FilterOp = { col: string; op: 'eq' | 'neq' | 'in' | 'like' | 'gte' | 'lte' | 'gt' | 'lt'; val: unknown };

class MySqlQueryBuilder implements PromiseLike<{ data: any; error: { message: string } | null }> {
  private endpoint: string;
  private table: string;
  private action: 'select' | 'insert' | 'upsert' | 'update' | 'delete' = 'select';
  private columns = '*';
  private filters: FilterOp[] = [];
  private orderCfg: { col: string; asc: boolean } | null = null;
  private limitVal: number | null = null;
  private singleRow = false;
  private payloadRows: unknown = null;
  private updateValues: Record<string, unknown> | null = null;
  private ignoreDuplicates = false;

  constructor(endpoint: string, table: string) {
    this.endpoint = endpoint;
    this.table = table;
  }

  select(columns = '*') {
    if (this.action === 'select') {
      this.columns = columns;
    }
    return this;
  }

  insert(rows: unknown) {
    this.action = 'insert';
    this.payloadRows = rows;
    return this;
  }

  upsert(rows: unknown, opts?: { onConflict?: string; ignoreDuplicates?: boolean }) {
    this.action = 'upsert';
    this.payloadRows = rows;
    this.ignoreDuplicates = !!opts?.ignoreDuplicates;
    return this;
  }

  update(values: Record<string, unknown>) {
    this.action = 'update';
    this.updateValues = values;
    return this;
  }

  delete() {
    this.action = 'delete';
    return this;
  }

  eq(col: string, val: unknown) {
    this.filters.push({ col, op: 'eq', val });
    return this;
  }

  in(col: string, val: unknown[]) {
    this.filters.push({ col, op: 'in', val });
    return this;
  }

  like(col: string, val: string) {
    this.filters.push({ col, op: 'like', val });
    return this;
  }

  gte(col: string, val: unknown) {
    this.filters.push({ col, op: 'gte', val });
    return this;
  }

  lte(col: string, val: unknown) {
    this.filters.push({ col, op: 'lte', val });
    return this;
  }

  gt(col: string, val: unknown) {
    this.filters.push({ col, op: 'gt', val });
    return this;
  }

  lt(col: string, val: unknown) {
    this.filters.push({ col, op: 'lt', val });
    return this;
  }

  neq(col: string, val: unknown) {
    this.filters.push({ col, op: 'neq', val });
    return this;
  }

  order(col: string, opts?: { ascending?: boolean }) {
    this.orderCfg = { col, asc: opts?.ascending !== false };
    return this;
  }

  limit(n: number) {
    this.limitVal = n;
    return this;
  }

  maybeSingle() {
    this.singleRow = true;
    this.limitVal = 1;
    return this;
  }

  single() {
    this.singleRow = true;
    this.limitVal = 1;
    return this;
  }

  private async execute(): Promise<{ data: any; error: { message: string } | null }> {
    try {
      const res = await fetch(this.endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: this.action,
          table: this.table,
          columns: this.columns,
          filters: this.filters,
          order: this.orderCfg,
          limit: this.limitVal,
          single: this.singleRow,
          rows: this.payloadRows,
          values: this.updateValues,
          ignoreDuplicates: this.ignoreDuplicates,
        }),
      });
      const json = await res.json();
      if (!res.ok || json.error) {
        return { data: null, error: { message: json?.error?.message || `HTTP ${res.status}` } };
      }
      return { data: json.data ?? (this.singleRow ? null : []), error: null };
    } catch (err) {
      return { data: null, error: { message: (err as Error)?.message || 'Network error' } };
    }
  }

  then<TResult1 = { data: any; error: { message: string } | null }, TResult2 = never>(
    onfulfilled?: ((value: { data: any; error: { message: string } | null }) => TResult1 | PromiseLike<TResult1>) | null,
    onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null
  ): Promise<TResult1 | TResult2> {
    return this.execute().then(onfulfilled, onrejected);
  }
}

export function createMysqlClient(endpoint = '/api/index.php') {
  return {
    from(table: string) {
      return new MySqlQueryBuilder(endpoint, table);
    },
    async rpc(fn: string, params: Record<string, unknown>) {
      try {
        const res = await fetch(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'rpc', fn, params }),
        });
        const json = await res.json();
        if (!res.ok || json.error) {
          return { data: null, error: { message: json?.error?.message || `HTTP ${res.status}` } };
        }
        return { data: json.data, error: null };
      } catch (err) {
        return { data: null, error: { message: (err as Error)?.message || 'Network error' } };
      }
    },
    channel(_name: string) {
      const ch = {
        on: () => ch,
        subscribe: () => ch,
      };
      return ch;
    },
    removeChannel(_ch: unknown) {
      return Promise.resolve('ok');
    },
  };
}
