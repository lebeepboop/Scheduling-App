// Tiny fake Supabase client for API-handler tests. Supports just the query
// shapes the request/boss handlers use: select chains ending in
// maybeSingle()/single() or awaited directly, plus insert()/update().
// Tests give a resolve function that maps a call to { data, error }.

export interface FakeCall {
  table: string;
  op: "select" | "insert" | "update";
  values: any;
  filters: Array<[string, string, any]>;
  single: boolean; // terminal maybeSingle()/single()
  columns: string; // what select() asked for
}

class FakeQuery {
  op: FakeCall["op"] = "select";
  values: any = undefined;
  filters: Array<[string, string, any]> = [];
  isSingle = false;
  columns = "";

  constructor(
    public table: string,
    public resolve: (call: FakeCall) => { data: any; error: any },
  ) {}

  select(columns = "") {
    this.columns = columns;
    return this;
  }
  eq(col: string, val: any) {
    this.filters.push([col, "eq", val]);
    return this;
  }
  gte(col: string, val: any) {
    this.filters.push([col, "gte", val]);
    return this;
  }
  lte(col: string, val: any) {
    this.filters.push([col, "lte", val]);
    return this;
  }
  in(col: string, vals: any[]) {
    this.filters.push([col, "in", vals]);
    return this;
  }
  order() {
    return this;
  }
  range() {
    return this;
  }
  insert(values: any) {
    this.op = "insert";
    this.values = values;
    return this;
  }
  update(values: any) {
    this.op = "update";
    this.values = values;
    return this;
  }
  maybeSingle() {
    this.isSingle = true;
    return Promise.resolve(this.resolve(this.asCall()));
  }
  single() {
    this.isSingle = true;
    return Promise.resolve(this.resolve(this.asCall()));
  }
  then<T>(onFulfilled: (r: { data: any; error: any }) => T) {
    return Promise.resolve(this.resolve(this.asCall())).then(onFulfilled);
  }
  asCall(): FakeCall {
    return { table: this.table, op: this.op, values: this.values, filters: this.filters, single: this.isSingle, columns: this.columns };
  }
}

export class FakeSupabase {
  constructor(
    public resolve: (call: FakeCall) => { data: any; error: any },
    public onRpc: (name: string, args: any) => { data: any; error: any } = () => ({ data: null, error: null }),
  ) {}
  rpc(name: string, args: any) {
    return Promise.resolve(this.onRpc(name, args));
  }
  from(table: string) {
    return new FakeQuery(table, this.resolve.bind(this));
  }
}

/** Minimal NextApiResponse capture (typed as any for the handful of methods used). */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function fakeRes(): any {
  const res: any = { statusCode: 0, body: undefined };
  res.status = (code: number) => {
    res.statusCode = code;
    return res;
  };
  res.json = (data: any) => {
    res.body = data;
    return res;
  };
  return res;
}

export function fakeReq(opts: { method?: string; body?: any; query?: any; token?: string }): any {
  return {
    method: opts.method ?? "POST",
    headers: opts.token ? { authorization: `Bearer ${opts.token}` } : {},
    body: opts.body ?? {},
    query: opts.query ?? {},
  };
}
