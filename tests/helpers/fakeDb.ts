/**
 * Minimal in-memory D1 stand-in for tests.
 *
 * Supports the statement shapes the repositories actually emit: SELECT with
 * WHERE (AND/OR/parens, comparisons, LIKE/ESCAPE, IS NULL, IN lists and
 * IN subqueries), ORDER BY, LIMIT/OFFSET, GROUP BY aggregates (COUNT/SUM),
 * one JOIN form, INSERT (with ON CONFLICT upserts), UPDATE (incl. CASE and
 * col+1), DELETE, and batch() with rollback on error. Uniqueness and
 * primary-key constraints mirror the real schema so race/dedupe behavior is
 * exercised, not mocked away.
 *
 * This is a test double, not a SQL engine: anything outside the supported
 * shapes throws, which surfaces queries the fake cannot verify.
 */

type Row = Record<string, unknown>;

const PRIMARY_KEYS: Record<string, string[]> = {
  users: ["telegram_id"],
  user_limits: ["telegram_id"],
  settings: ["key"],
  notification_outbox: ["id"],
  processed_updates: ["update_id"],
  ui_state: ["telegram_id"],
  callbacks: ["id"],
  rate_limits: ["user_key", "action", "window_start"],
  audit_log: ["id"],
  domains: ["id"],
  inboxes: ["id"],
  messages: ["id"],
  attachments: ["id"],
  sessions: ["id"],
};

const UNIQUE_SETS: Record<string, string[][]> = {
  domains: [["name"]],
  inboxes: [["address"], ["domain_id", "local_part"]],
  attachments: [["r2_key"]],
};

function uniqueViolation(table: string, cols: string[]): Error {
  return new Error(`UNIQUE constraint failed: ${table}.${cols.join(", ")}`);
}

type Token =
  | { kind: "ident"; value: string }
  | { kind: "number"; value: number }
  | { kind: "string"; value: string }
  | { kind: "param" }
  | { kind: "op"; value: string }
  | { kind: "punct"; value: string };

function tokenize(input: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  while (i < input.length) {
    const ch = input[i]!;
    if (/\s/.test(ch)) {
      i += 1;
      continue;
    }
    if (ch === "?") {
      tokens.push({ kind: "param" });
      i += 1;
      continue;
    }
    if (ch === "'") {
      let j = i + 1;
      let value = "";
      while (j < input.length) {
        if (input[j] === "'") {
          if (input[j + 1] === "'") {
            value += "'";
            j += 2;
          } else {
            j += 1;
            break;
          }
        } else {
          value += input[j];
          j += 1;
        }
      }
      tokens.push({ kind: "string", value });
      i = j;
      continue;
    }
    if (/[0-9]/.test(ch)) {
      let j = i;
      while (j < input.length && /[0-9.]/.test(input[j]!)) j += 1;
      tokens.push({ kind: "number", value: Number(input.slice(i, j)) });
      i = j;
      continue;
    }
    if (/[A-Za-z_]/.test(ch)) {
      let j = i;
      while (j < input.length && /[A-Za-z0-9_.$]/.test(input[j]!)) j += 1;
      tokens.push({ kind: "ident", value: input.slice(i, j) });
      i = j;
      continue;
    }
    const two = input.slice(i, i + 2);
    if (["<=", ">=", "<>", "!="].includes(two)) {
      tokens.push({ kind: "op", value: two });
      i += 2;
      continue;
    }
    if ("<>=+-".includes(ch)) {
      tokens.push({ kind: "op", value: ch });
      i += 1;
      continue;
    }
    if ("(),".includes(ch)) {
      tokens.push({ kind: "punct", value: ch });
      i += 1;
      continue;
    }
    if (ch === "*") {
      tokens.push({ kind: "op", value: "*" });
      i += 1;
      continue;
    }
    throw new Error(
      `FakeDb: unexpected character ${JSON.stringify(ch)} in ${JSON.stringify(input)}`,
    );
  }
  return tokens;
}

type Expr =
  | { type: "col"; name: string }
  | { type: "param"; index: number }
  | { type: "literal"; value: unknown }
  | { type: "binary"; op: string; left: Expr; right: Expr };

interface ConditionParser {
  tokens: Token[];
  pos: number;
  params: unknown[];
  /** Next sequential ? index, counted independently of the values array. */
  paramCount: number;
  db: FakeDb;
  tables: Map<string, Row[]>;
}

function isKeyword(tok: Token | undefined, word: string): boolean {
  return tok?.kind === "ident" && tok.value.toUpperCase() === word;
}

function parseOperand(p: ConditionParser): Expr {
  const tok = p.tokens[p.pos];
  if (!tok) throw new Error("FakeDb: unexpected end of condition");
  if (tok.kind === "param") {
    p.pos += 1;
    return { type: "param", index: p.paramCount++, value: undefined } as unknown as Expr;
  }
  if (tok.kind === "string") {
    p.pos += 1;
    return { type: "literal", value: tok.value };
  }
  if (tok.kind === "number") {
    p.pos += 1;
    return { type: "literal", value: tok.value };
  }
  if (tok.kind === "ident") {
    const word = tok.value.toUpperCase();
    if (word === "NULL") {
      p.pos += 1;
      return { type: "literal", value: null };
    }
    if (word === "TRUE") {
      p.pos += 1;
      return { type: "literal", value: 1 };
    }
    if (word === "FALSE") {
      p.pos += 1;
      return { type: "literal", value: 0 };
    }
    p.pos += 1;
    return { type: "col", name: tok.value };
  }
  throw new Error(`FakeDb: unexpected token ${JSON.stringify(tok)} in condition`);
}

function evalOperand(expr: Expr, row: Row, params: unknown[]): unknown {
  switch (expr.type) {
    case "col":
      return lookupCol(row, expr.name);
    case "param":
      return params[(expr as unknown as { index: number }).index];
    case "literal":
      return expr.value;
    case "binary": {
      const left = evalOperand(expr.left, row, params) as number;
      const right = evalOperand(expr.right, row, params) as number;
      if (expr.op === "+") return (left ?? 0) + (right ?? 0);
      if (expr.op === "-") return (left ?? 0) - (right ?? 0);
      return null;
    }
  }
}

function lookupCol(row: Row, name: string): unknown {
  if (name in row) return row[name];
  const lower = name.toLowerCase();
  for (const key of Object.keys(row)) {
    if (key.toLowerCase() === lower) return row[key];
  }
  // Unqualified name against a qualified row (JOIN): match suffix.
  for (const key of Object.keys(row)) {
    const parts = key.split(".");
    if (parts[parts.length - 1]!.toLowerCase() === lower) return row[key];
  }
  return undefined;
}

function likeToRegex(pattern: string, escapeChar: string): RegExp {
  let re = "^";
  for (let i = 0; i < pattern.length; i += 1) {
    const ch = pattern[i]!;
    if (ch === escapeChar && i + 1 < pattern.length) {
      re += pattern[i + 1]!.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      i += 1;
    } else if (ch === "%") {
      re += ".*";
    } else if (ch === "_") {
      re += ".";
    } else {
      re += ch.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    }
  }
  return new RegExp(`${re}$`, "s");
}

type Cond =
  | { type: "and"; parts: Cond[] }
  | { type: "or"; parts: Cond[] }
  | { type: "cmp"; op: string; left: Expr; right: Expr | null; extra?: unknown }
  | { type: "in"; left: Expr; values: Expr[] | { subquery: SelectPlan } }
  | { type: "isnull"; left: Expr; negated: boolean }
  | { type: "true" };

function parseCondition(p: ConditionParser): Cond {
  return parseOr(p);
}

function parseOr(p: ConditionParser): Cond {
  const parts = [parseAnd(p)];
  while (isKeyword(p.tokens[p.pos], "OR")) {
    p.pos += 1;
    parts.push(parseAnd(p));
  }
  return parts.length === 1 ? parts[0]! : { type: "or", parts };
}

function parseAnd(p: ConditionParser): Cond {
  const parts = [parsePrimary(p)];
  while (isKeyword(p.tokens[p.pos], "AND")) {
    p.pos += 1;
    parts.push(parsePrimary(p));
  }
  return parts.length === 1 ? parts[0]! : { type: "and", parts };
}

function parsePrimary(p: ConditionParser): Cond {
  const tok = p.tokens[p.pos];
  if (tok?.kind === "punct" && tok.value === "(") {
    p.pos += 1;
    const inner = parseOr(p);
    const close = p.tokens[p.pos];
    if (close?.kind !== "punct" || close.value !== ")") throw new Error("FakeDb: expected )");
    p.pos += 1;
    return inner;
  }
  const left = parseOperandWithParams(p);
  const next = p.tokens[p.pos];
  if (isKeyword(next, "IS")) {
    p.pos += 1;
    let negated = false;
    if (isKeyword(p.tokens[p.pos], "NOT")) {
      negated = true;
      p.pos += 1;
    }
    if (!isKeyword(p.tokens[p.pos], "NULL")) throw new Error("FakeDb: expected NULL after IS");
    p.pos += 1;
    return { type: "isnull", left, negated };
  }
  if (isKeyword(next, "NOT")) {
    // NOT IN
    p.pos += 1;
    if (!isKeyword(p.tokens[p.pos], "IN")) throw new Error("FakeDb: expected IN after NOT");
    p.pos += 1;
    return parseIn(p, left, true);
  }
  if (isKeyword(next, "IN")) {
    p.pos += 1;
    return parseIn(p, left, false);
  }
  if (isKeyword(next, "LIKE")) {
    p.pos += 1;
    const right = parseOperandWithParams(p);
    let escapeChar = "\\";
    if (isKeyword(p.tokens[p.pos], "ESCAPE")) {
      p.pos += 1;
      const esc = parseOperandWithParams(p);
      escapeChar = String((esc as { value?: unknown }).value ?? "\\");
    }
    return { type: "cmp", op: "LIKE", left, right, extra: escapeChar };
  }
  if (next?.kind === "op" && ["=", "<", ">", "<=", ">=", "<>", "!="].includes(next.value)) {
    p.pos += 1;
    const right = parseOperandWithParams(p);
    return { type: "cmp", op: next.value, left, right };
  }
  throw new Error(`FakeDb: unsupported condition near token ${JSON.stringify(next)}`);
}

function parseOperandWithParams(p: ConditionParser): Expr {
  const tok = p.tokens[p.pos];
  if (tok?.kind === "param") {
    const index = p.paramCount++;
    p.pos += 1;
    return { type: "param", index } as unknown as Expr;
  }
  return parseOperand(p);
}

function parseIn(p: ConditionParser, left: Expr, negated: boolean): Cond {
  const open = p.tokens[p.pos];
  if (open?.kind !== "punct" || open.value !== "(") throw new Error("FakeDb: expected ( after IN");
  p.pos += 1;
  if (isKeyword(p.tokens[p.pos], "SELECT")) {
    // Slice only up to the matching close paren of this IN ( ... ) group.
    let depth = 1;
    let endIdx = p.pos;
    while (endIdx < p.tokens.length && depth > 0) {
      const t = p.tokens[endIdx]!;
      if (t.kind === "punct" && t.value === "(") depth += 1;
      if (t.kind === "punct" && t.value === ")") depth -= 1;
      if (depth === 0) break;
      endIdx += 1;
    }
    const subSql = tokensToSql(p.tokens.slice(p.pos, endIdx));
    const plan = parseSelect(subSql, p.db);
    p.pos = endIdx + 1;
    const cond: Cond = { type: "in", left, values: { subquery: plan } };
    return negated ? { type: "cmp", op: "NOTIN", left, right: null, extra: cond } : cond;
  }
  const values: Expr[] = [];
  while (true) {
    values.push(parseOperandWithParams(p));
    const t = p.tokens[p.pos];
    if (t?.kind === "punct" && t.value === ",") {
      p.pos += 1;
      continue;
    }
    if (t?.kind === "punct" && t.value === ")") {
      p.pos += 1;
      break;
    }
    throw new Error("FakeDb: expected , or ) in IN list");
  }
  const cond: Cond = { type: "in", left, values };
  return negated ? { type: "cmp", op: "NOTIN", left, right: null, extra: cond } : cond;
}

function tokensToSql(tokens: Token[]): string {
  return tokens
    .map((t) => {
      if (t.kind === "string") return `'${t.value.replace(/'/g, "''")}'`;
      if (t.kind === "param") return "?";
      return t.value;
    })
    .join(" ");
}

function evalCond(cond: Cond, row: Row, params: unknown[], db: FakeDb): boolean {
  switch (cond.type) {
    case "true":
      return true;
    case "and":
      return cond.parts.every((c) => evalCond(c, row, params, db));
    case "or":
      return cond.parts.some((c) => evalCond(c, row, params, db));
    case "isnull": {
      const v = evalOperand(cond.left, row, params);
      const isNull = v === null || v === undefined;
      return cond.negated ? !isNull : isNull;
    }
    case "in": {
      const v = evalOperand(cond.left, row, params);
      let set: unknown[];
      if (Array.isArray(cond.values)) {
        set = cond.values.map((e) => evalOperand(e, row, params));
      } else {
        const rows = executeSelect(cond.values.subquery, db, params);
        const colName = Object.keys(rows[0] ?? {})[0];
        set = colName ? rows.map((r) => r[colName]) : [];
      }
      return set.some((x) => x === v);
    }
    case "cmp": {
      if (cond.op === "NOTIN") {
        return !evalCond(cond.extra as Cond, row, params, db);
      }
      if (cond.op === "LIKE") {
        const left = evalOperand(cond.left, row, params);
        const pattern = evalOperand(cond.right!, row, params);
        if (left === null || left === undefined || pattern === null || pattern === undefined)
          return false;
        return likeToRegex(String(pattern), String(cond.extra ?? "\\")).test(String(left));
      }
      const left = evalOperand(cond.left, row, params);
      const right = evalOperand(cond.right!, row, params);
      if (left === null || left === undefined || right === null || right === undefined)
        return false;
      switch (cond.op) {
        case "=":
          return left === right;
        case "<":
          return (left as number) < (right as number);
        case ">":
          return (left as number) > (right as number);
        case "<=":
          return (left as number) <= (right as number);
        case ">=":
          return (left as number) >= (right as number);
        case "<>":
        case "!=":
          return left !== right;
        default:
          throw new Error(`FakeDb: unsupported operator ${cond.op}`);
      }
    }
  }
}

interface SelectPlan {
  columns: Array<{ expr: string; alias: string | null }>;
  fromTable: string;
  fromAlias: string | null;
  join: { table: string; alias: string | null; on: string } | null;
  whereSql: string | null;
  groupBy: string[];
  orderBy: Array<{ expr: string; desc: boolean }>;
  limit: { value: number | "param"; paramIndex: number } | null;
  offset: { value: number | "param"; paramIndex: number } | null;
}

function splitTopLevel(sql: string, keyword: string): [string, string | null] {
  const re = new RegExp(`\\b${keyword}\\b`, "i");
  const m = re.exec(sql);
  if (!m) return [sql, null];
  return [sql.slice(0, m.index).trim(), sql.slice(m.index + m[0].length).trim()];
}

function parseSelect(sql: string, db: FakeDb): SelectPlan {
  const normalized = sql.replace(/\s+/g, " ").trim().replace(/;$/, "");
  const [beforeFrom, afterFrom] = splitTopLevel(normalized, "FROM");
  const colsPart = beforeFrom.replace(/^SELECT\s+/i, "").trim();
  const columns = colsPart.split(",").map((part) => {
    const m = part.trim().match(/^(.*?)(?:\s+AS\s+(\w+))$/i);
    if (m) return { expr: m[1]!.trim(), alias: m[2]! };
    const bits = part.trim().split(/\s+/);
    if (bits.length === 2) return { expr: bits[0]!, alias: bits[1]! };
    return { expr: part.trim(), alias: null };
  });
  // Constant SELECT without FROM (e.g. SELECT 1 AS ok): one synthetic row.
  if (afterFrom === null) {
    return {
      columns,
      fromTable: "",
      fromAlias: null,
      join: null,
      whereSql: null,
      groupBy: [],
      orderBy: [],
      limit: null,
      offset: null,
    };
  }

  let rest = afterFrom;
  let whereSql: string | null = null;
  let groupBy: string[] = [];
  let orderBy: Array<{ expr: string; desc: boolean }> = [];
  let limit: SelectPlan["limit"] = null;
  let offset: SelectPlan["offset"] = null;

  const [restNoOrder, orderPart] = splitTopLevel(rest, "ORDER BY");
  if (orderPart !== null) {
    const [orderStr, limitPart] = splitTopLevel(orderPart, "LIMIT");
    orderBy = orderStr.split(",").map((piece) => {
      const bits = piece.trim().split(/\s+/);
      const last = bits[bits.length - 1]!.toUpperCase();
      const desc = last === "DESC";
      const expr = desc || last === "ASC" ? bits.slice(0, -1).join(" ") : piece.trim();
      return { expr, desc };
    });
    rest = restNoOrder;
    if (limitPart !== null) {
      const [limitStr, offsetPart] = splitTopLevel(limitPart, "OFFSET");
      limit = parseLimit(limitStr.trim());
      if (offsetPart !== null) offset = parseLimit(offsetPart.trim());
    }
  } else {
    const [restNoLimit, limitPart] = splitTopLevel(rest, "LIMIT");
    if (limitPart !== null) {
      const [limitStr, offsetPart] = splitTopLevel(limitPart, "OFFSET");
      limit = parseLimit(limitStr.trim());
      if (offsetPart !== null) offset = parseLimit(offsetPart.trim());
      rest = restNoLimit;
    }
  }

  const [restNoGroup, groupPart] = splitTopLevel(rest, "GROUP BY");
  if (groupPart !== null) {
    groupBy = groupPart.split(",").map((s) => s.trim());
    rest = restNoGroup;
  }
  const [fromPart, wherePart] = splitTopLevel(rest, "WHERE");
  if (wherePart !== null) whereSql = wherePart;

  const joinMatch = fromPart.match(/^(\w+)(?:\s+(\w+))?\s+JOIN\s+(\w+)(?:\s+(\w+))?\s+ON\s+(.+)$/i);
  let fromTable: string;
  let fromAlias: string | null = null;
  let join: SelectPlan["join"] = null;
  if (joinMatch) {
    fromTable = joinMatch[1]!;
    fromAlias = joinMatch[2] ?? null;
    join = { table: joinMatch[3]!, alias: joinMatch[4] ?? null, on: joinMatch[5]!.trim() };
  } else {
    const bits = fromPart.trim().split(/\s+/);
    fromTable = bits[0]!;
    fromAlias = bits[1] ?? null;
  }
  void db;
  return { columns, fromTable, fromAlias, join, whereSql, groupBy, orderBy, limit, offset };
}

function parseLimit(s: string): { value: number | "param"; paramIndex: number } {
  if (s === "?") return { value: "param", paramIndex: -1 };
  const n = Number(s);
  if (!Number.isFinite(n)) throw new Error(`FakeDb: bad LIMIT ${s}`);
  return { value: n, paramIndex: -1 };
}

function resolveParams(sql: string, values: unknown[]): { sql: string; paramCount: number } {
  return { sql, paramCount: (sql.match(/\?/g) ?? []).length };
}

function buildConditionParser(
  whereSql: string,
  db: FakeDb,
  values: unknown[],
): { cond: Cond; paramOrder: number[] } {
  // Assign param indexes in textual order.
  const tokens = tokenize(whereSql);
  let paramCounter = 0;
  const indexed: Token[] = tokens.map((t) => {
    if (t.kind === "param") {
      const tok = { kind: "param", index: paramCounter } as unknown as Token;
      paramCounter += 1;
      return tok;
    }
    return t;
  });
  const parser: ConditionParser = {
    tokens: indexed,
    pos: 0,
    params: values,
    paramCount: 0,
    db,
    tables: db.tables,
  };
  const cond = parseCondition(parser);
  return { cond, paramOrder: [] };
}

function evalExprWithParams(expr: Expr, row: Row, values: unknown[]): unknown {
  if (expr.type === "param") return values[(expr as unknown as { index: number }).index];
  return evalOperand(expr, row, values);
}

function executeSelect(plan: SelectPlan, db: FakeDb, values: unknown[]): Row[] {
  let rows: Row[] =
    plan.fromTable === "" ? [{}] : (db.tables.get(plan.fromTable) ?? []).map((r) => ({ ...r }));
  // Qualify keys for JOIN handling.
  if (plan.join) {
    const rightRows = db.tables.get(plan.join.table) ?? [];
    const joined: Row[] = [];
    for (const left of rows) {
      for (const right of rightRows) {
        const combined: Row = {};
        const leftPrefix = plan.fromAlias ?? plan.fromTable;
        const rightPrefix = plan.join.alias ?? plan.join.table;
        for (const [k, v] of Object.entries(left)) {
          combined[`${leftPrefix}.${k}`] = v;
          if (!(k in combined)) combined[k] = v;
        }
        for (const [k, v] of Object.entries(right)) {
          combined[`${rightPrefix}.${k}`] = v;
          if (!(k in combined)) combined[k] = v;
        }
        const onTokens = tokenize(plan.join.on);
        const onParser: ConditionParser = {
          tokens: onTokens,
          pos: 0,
          params: values,
          paramCount: 0,
          db,
          tables: db.tables,
        };
        // ON conditions here are simple equalities; evaluate via condition parser
        // with params already consumed (no params expected in ON).
        const onCond = parseCondition(onParser);
        if (evalCond(onCond, combined, values, db)) joined.push(combined);
      }
    }
    rows = joined;
  }

  if (plan.whereSql) {
    const { cond } = buildConditionParser(plan.whereSql, db, values);
    rows = rows.filter((row) => evalCond(cond, row, values, db));
  }

  // GROUP BY aggregates.
  if (plan.groupBy.length > 0) {
    const groups = new Map<string, Row[]>();
    for (const row of rows) {
      const key = plan.groupBy.map((g) => String(lookupCol(row, g))).join("|");
      const list = groups.get(key) ?? [];
      list.push(row);
      groups.set(key, list);
    }
    rows = [...groups.values()].map((groupRows) =>
      projectRow(plan, groupRows, values, groupRows[0]!),
    );
    return applyOrderLimit(rows, plan, values);
  }

  const projected = rows.map((row) => projectRow(plan, [row], values, row));
  // Bare aggregates without GROUP BY collapse the whole filtered set.
  if (plan.groupBy.length === 0 && plan.columns.some((c) => /COUNT\s*\(|SUM\s*\(/i.test(c.expr))) {
    return applyOrderLimit([projectRow(plan, rows, values, rows[0] ?? {})], plan, values);
  }
  return applyOrderLimit(projected, plan, values, rows);
}

function projectRow(plan: SelectPlan, groupRows: Row[], values: unknown[], sample: Row): Row {
  const out: Row = {};
  const isAggregate = plan.columns.some((c) => /COUNT\s*\(|SUM\s*\(/i.test(c.expr));
  for (const col of plan.columns) {
    const expr = col.expr.trim();
    if (expr === "*") {
      Object.assign(out, sample);
      continue;
    }
    const countMatch = expr.match(/^COUNT\(\*\)$/i);
    const sumMatch =
      expr.match(/^COALESCE\(SUM\(([\w.]+)\),\s*0\)$/i) ?? expr.match(/^SUM\(([\w.]+)\)$/i);
    let value: unknown;
    if (countMatch) {
      value = groupRows.length;
    } else if (sumMatch) {
      const colName = sumMatch[1]!;
      let total = 0;
      let any = false;
      for (const r of groupRows) {
        const v = lookupCol(r, colName);
        if (typeof v === "number") {
          total += v;
          any = true;
        }
      }
      value = any || /COALESCE/i.test(expr) ? total : null;
    } else if (/^\d+$/.test(expr)) {
      value = Number(expr);
    } else if (/^'.*'$/.test(expr)) {
      value = expr.slice(1, -1);
    } else {
      value = lookupCol(sample, expr);
    }
    const key = col.alias ?? (expr.includes(".") ? expr.split(".").pop()! : expr);
    out[key] = value;
    void isAggregate;
  }
  return out;
}

function applyOrderLimit(
  rows: Row[],
  plan: SelectPlan,
  values: unknown[],
  sourceRows?: Row[],
): Row[] {
  let out = rows;
  if (plan.orderBy.length > 0) {
    const decorated = out.map((row, i) => ({ row, i, src: sourceRows?.[i] ?? row }));
    decorated.sort((a, b) => {
      for (const ord of plan.orderBy) {
        const av = lookupCol(a.src, ord.expr);
        const bv = lookupCol(b.src, ord.expr);
        if (av === bv) continue;
        if (av === null || av === undefined) return 1;
        if (bv === null || bv === undefined) return -1;
        const cmp = (av as number) < (bv as number) ? -1 : 1;
        return ord.desc ? -cmp : cmp;
      }
      return a.i - b.i;
    });
    out = decorated.map((d) => d.row);
  }
  // LIMIT/OFFSET params: params are consumed in textual order across the
  // whole statement; approximate by counting ? before LIMIT in the original
  // SQL is handled by callers passing values in order — LIMIT ? is always
  // the last param(s) in our statements, so take from the end.
  let limitVal: number | null = null;
  let offsetVal = 0;
  if (plan.limit) {
    limitVal =
      plan.limit.value === "param"
        ? (values[values.length - (plan.offset ? 2 : 1)] as number)
        : plan.limit.value;
  }
  if (plan.offset) {
    offsetVal =
      plan.offset.value === "param" ? (values[values.length - 1] as number) : plan.offset.value;
  }
  if (offsetVal) out = out.slice(offsetVal);
  if (limitVal !== null) out = out.slice(0, limitVal);
  return out;
}

class FakeStatement {
  constructor(
    private readonly db: FakeDb,
    private readonly sql: string,
    private values: unknown[] = [],
  ) {}

  bind(...values: unknown[]): FakeStatement {
    this.values = values;
    return this;
  }

  async first<T = unknown>(): Promise<T | null> {
    const rows = this.db.execute(this.sql, this.values);
    const first = (rows as { results?: Row[] }).results?.[0];
    return (first ?? null) as T | null;
  }

  async all<T = unknown>(): Promise<{ results: T[] }> {
    const res = this.db.execute(this.sql, this.values) as { results: Row[] };
    return { results: res.results as T[] };
  }

  async run<T = unknown>(): Promise<{ success: boolean; meta: { changes: number } }> {
    const res = this.db.execute(this.sql, this.values) as { changes: number };
    return { success: true, meta: { changes: res.changes ?? 0 } } as unknown as {
      success: boolean;
      meta: { changes: number };
    };
  }

  async raw<T = unknown>(): Promise<T[]> {
    const res = this.db.execute(this.sql, this.values) as { results: Row[] };
    return res.results.map((r) => Object.values(r)) as T[];
  }

  getSql(): string {
    return this.sql;
  }

  getValues(): unknown[] {
    return this.values;
  }
}

export class FakeDb {
  tables: Map<string, Row[]> = new Map();
  /** When set, execute() throws this error (transient-failure simulation). */
  failWith: Error | null = null;

  constructor() {
    for (const table of Object.keys(PRIMARY_KEYS)) this.tables.set(table, []);
  }

  prepare(sql: string): FakeStatement {
    return new FakeStatement(this, sql);
  }

  async batch<T = unknown>(
    statements: FakeStatement[],
  ): Promise<Array<{ success: boolean; meta: { changes: number } }>> {
    const snapshot = new Map<string, Row[]>();
    for (const [k, v] of this.tables)
      snapshot.set(
        k,
        v.map((r) => ({ ...r })),
      );
    const results: Array<{ success: boolean; meta: { changes: number } }> = [];
    try {
      for (const st of statements) {
        const res = this.execute(st.getSql(), st.getValues()) as { changes: number };
        results.push({ success: true, meta: { changes: res.changes ?? 0 } });
      }
    } catch (err) {
      this.tables = snapshot;
      throw err;
    }
    return results as unknown as Array<{ success: boolean; meta: { changes: number } }>;
  }

  async exec(_query: string): Promise<{ count: number; duration: number }> {
    return { count: 0, duration: 0 };
  }

  execute(sql: string, values: unknown[]): { results?: Row[]; changes?: number } {
    if (this.failWith) throw this.failWith;
    const normalized = sql.replace(/\s+/g, " ").trim();
    const upper = normalized.toUpperCase();
    if (upper.startsWith("SELECT")) {
      const plan = parseSelect(normalized, this);
      // Rewrite LIMIT ? param indexes: values are in textual order; the
      // condition parser consumed params in order, but LIMIT params sit at
      // the end — executeSelect/applyOrderLimit read them from the tail.
      const rows = executeSelect(plan, this, values);
      return { results: rows };
    }
    if (upper.startsWith("INSERT")) return { changes: this.executeInsert(normalized, values) };
    if (upper.startsWith("UPDATE")) return { changes: this.executeUpdate(normalized, values) };
    if (upper.startsWith("DELETE")) return { changes: this.executeDelete(normalized, values) };
    throw new Error(`FakeDb: unsupported statement: ${sql}`);
  }

  private resolveValueTokens(part: string, values: unknown[], paramCursor: { i: number }): unknown {
    const trimmed = part.trim();
    if (trimmed === "?") {
      const v = values[paramCursor.i];
      paramCursor.i += 1;
      return v;
    }
    if (/^'.*'$/.test(trimmed)) return trimmed.slice(1, -1).replace(/''/g, "'");
    if (/^-?\d+$/.test(trimmed)) return Number(trimmed);
    if (/^NULL$/i.test(trimmed)) return null;
    throw new Error(`FakeDb: unsupported value ${trimmed}`);
  }

  private executeInsert(sql: string, values: unknown[]): number {
    const m = sql.match(/^INSERT INTO (\w+)\s*\(([^)]+)\)\s*VALUES\s*\(([^)]+)\)(.*)$/i);
    if (!m) throw new Error(`FakeDb: unsupported INSERT: ${sql}`);
    const table = m[1]!;
    const cols = m[2]!.split(",").map((s) => s.trim());
    const rawVals = splitValues(m[3]!);
    const tail = m[4]!.trim();
    const cursor = { i: 0 };
    const row: Row = {};
    rawVals.forEach((part, idx) => {
      row[cols[idx]!] = this.resolveValueTokens(part, values, cursor);
    });
    const rows = this.tables.get(table) ?? [];
    const conflict = this.findConflict(table, row);
    if (conflict) {
      const upsert = tail.match(/^ON CONFLICT\(([^)]+)\)\s+DO UPDATE SET\s+(.+)$/i);
      if (!upsert) throw uniqueViolation(table, PRIMARY_KEYS[table] ?? ["id"]);
      const setPart = upsert[2]!;
      for (const assignment of setPart.split(",")) {
        const am = assignment.trim().match(/^(\w+)\s*=\s*excluded\.(\w+)$/);
        if (!am) throw new Error(`FakeDb: unsupported upsert assignment ${assignment}`);
        conflict[am[1]!] = row[am[2]!];
      }
      return 1;
    }
    rows.push(row);
    this.tables.set(table, rows);
    return 1;
  }

  private findConflict(table: string, row: Row): Row | null {
    const rows = this.tables.get(table) ?? [];
    const pk = PRIMARY_KEYS[table] ?? [];
    for (const existing of rows) {
      if (pk.length > 0 && pk.every((c) => existing[c] === row[c])) return existing;
    }
    for (const unique of UNIQUE_SETS[table] ?? []) {
      for (const existing of rows) {
        if (unique.every((c) => existing[c] === row[c])) return existing;
      }
    }
    // Partial unique indexes on messages.
    if (table === "messages") {
      for (const existing of rows) {
        if (
          row["message_id_header"] !== null &&
          row["message_id_header"] !== undefined &&
          existing["inbox_id"] === row["inbox_id"] &&
          existing["message_id_header"] === row["message_id_header"]
        ) {
          return existing;
        }
        if (
          row["dedup_hash"] !== null &&
          row["dedup_hash"] !== undefined &&
          existing["inbox_id"] === row["inbox_id"] &&
          existing["dedup_hash"] === row["dedup_hash"]
        ) {
          return existing;
        }
      }
    }
    return null;
  }

  private executeUpdate(sql: string, values: unknown[]): number {
    const m = sql.match(/^UPDATE (\w+)\s+SET\s+(.+?)(?:\s+WHERE\s+(.+))?$/i);
    if (!m) throw new Error(`FakeDb: unsupported UPDATE: ${sql}`);
    const table = m[1]!;
    const setPart = m[2]!;
    const whereSql = m[3] ?? null;
    const rows = this.tables.get(table) ?? [];
    // Split SET assignments on top-level commas (CASE ... END contains commas? No.)
    const assignments = splitValues(setPart);
    // Params appear in SET first, then WHERE (textual order).
    let paramIndex = 0;
    const parsedAssignments: Array<
      | { col: string; kind: "value"; value: unknown }
      | { col: string; kind: "colPlus"; delta: number }
      | { col: string; kind: "case"; condSql: string; thenSql: string; elseSql: string }
    > = [];
    for (const assignment of assignments) {
      const am = assignment.trim().match(/^([\w.]+)\s*=\s*(.+)$/s);
      if (!am) throw new Error(`FakeDb: bad SET assignment ${assignment}`);
      const col = am[1]!;
      const rhs = am[2]!.trim();
      const caseMatch = rhs.match(/^CASE WHEN (.+) THEN (.+) ELSE (.+) END$/is);
      if (caseMatch) {
        parsedAssignments.push({
          col,
          kind: "case",
          condSql: caseMatch[1]!,
          thenSql: caseMatch[2]!,
          elseSql: caseMatch[3]!,
        });
        continue;
      }
      const plusMatch = rhs.match(/^([\w.]+)\s*\+\s*(-?\d+)$/);
      if (plusMatch && plusMatch[1] === col) {
        parsedAssignments.push({ col, kind: "colPlus", delta: Number(plusMatch[2]) });
        continue;
      }
      if (rhs === "?") {
        parsedAssignments.push({ col, kind: "value", value: values[paramIndex] });
        paramIndex += 1;
        continue;
      }
      if (/^'.*'$/.test(rhs)) {
        parsedAssignments.push({ col, kind: "value", value: rhs.slice(1, -1) });
        continue;
      }
      if (/^NULL$/i.test(rhs)) {
        parsedAssignments.push({ col, kind: "value", value: null });
        continue;
      }
      if (/^-?\d+$/.test(rhs)) {
        parsedAssignments.push({ col, kind: "value", value: Number(rhs) });
        continue;
      }
      throw new Error(`FakeDb: unsupported SET rhs ${rhs}`);
    }
    const whereValues = values.slice(paramIndex);
    let targets = rows;
    if (whereSql) {
      const { cond } = buildConditionParser(whereSql, this, whereValues);
      // Remap param indexes: condition parser indexes from 0 over whereValues.
      targets = rows.filter((row) => evalCondWithRemap(cond, row, whereValues, this));
    }
    for (const row of targets) {
      for (const assignment of parsedAssignments) {
        if (assignment.kind === "value") {
          row[assignment.col] = assignment.value;
        } else if (assignment.kind === "colPlus") {
          row[assignment.col] = ((row[assignment.col] as number) ?? 0) + assignment.delta;
        } else {
          const { cond } = buildConditionParser(assignment.condSql, this, whereValues);
          const condTrue = evalCondWithRemap(cond, row, whereValues, this);
          const branchSql = condTrue ? assignment.thenSql : assignment.elseSql;
          row[assignment.col] = evalBranch(branchSql, row, whereValues);
        }
      }
    }
    return targets.length;
  }

  private executeDelete(sql: string, values: unknown[]): number {
    const m = sql.match(/^DELETE FROM (\w+)(?:\s+WHERE\s+(.+))?$/i);
    if (!m) throw new Error(`FakeDb: unsupported DELETE: ${sql}`);
    const table = m[1]!;
    const whereSql = m[2] ?? null;
    const rows = this.tables.get(table) ?? [];
    if (!whereSql) {
      this.tables.set(table, []);
      return rows.length;
    }
    const { cond } = buildConditionParser(whereSql, this, values);
    const kept: Row[] = [];
    let deleted = 0;
    for (const row of rows) {
      if (evalCondWithRemap(cond, row, values, this)) deleted += 1;
      else kept.push(row);
    }
    this.tables.set(table, kept);
    return deleted;
  }
}

function splitValues(s: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let current = "";
  let inString = false;
  for (let i = 0; i < s.length; i += 1) {
    const ch = s[i]!;
    if (inString) {
      current += ch;
      if (ch === "'") {
        if (s[i + 1] === "'") {
          current += s[i + 1];
          i += 1;
        } else {
          inString = false;
        }
      }
      continue;
    }
    if (ch === "'") {
      inString = true;
      current += ch;
      continue;
    }
    if (ch === "(") depth += 1;
    if (ch === ")") depth -= 1;
    if (ch === "," && depth === 0) {
      parts.push(current.trim());
      current = "";
      continue;
    }
    current += ch;
  }
  if (current.trim()) parts.push(current.trim());
  return parts;
}

function evalCondWithRemap(cond: Cond, row: Row, values: unknown[], db: FakeDb): boolean {
  // Condition param indexes were assigned from 0 over the values slice
  // passed to the parser; evalOperand reads params[index] directly, which
  // matches because parseOperandWithParams assigns sequential indexes.
  return evalCond(cond, row, values, db);
}

function evalBranch(branchSql: string, row: Row, values: unknown[]): unknown {
  const trimmed = branchSql.trim();
  const minus = trimmed.match(/^([\w.]+)\s*-\s*(\d+)$/);
  if (minus) return ((lookupCol(row, minus[1]!) as number) ?? 0) - Number(minus[2]);
  if (/^\d+$/.test(trimmed)) return Number(trimmed);
  if (/^'.*'$/.test(trimmed)) return trimmed.slice(1, -1);
  if (/^NULL$/i.test(trimmed)) return null;
  const col = trimmed.match(/^([\w.]+)$/);
  if (col) return lookupCol(row, col[1]!);
  throw new Error(`FakeDb: unsupported CASE branch ${branchSql}`);
}

export function fakeEnv(overrides: Record<string, unknown> = {}): {
  DB: FakeDb;
  [key: string]: unknown;
} {
  const db = new FakeDb();
  return {
    DB: db,
    EMAIL_DOMAINS: "example.com",
    TELEGRAM_ADMIN_ID: "999",
    TELEGRAM_BOT_TOKEN: "test-token",
    TELEGRAM_WEBHOOK_SECRET: "test-secret",
    ...overrides,
  };
}
