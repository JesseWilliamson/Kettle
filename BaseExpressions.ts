import { RE2JS } from "re2js";

// Base expressions are parsed and interpreted. No generated code, dynamic imports or ambient object access.
export type Lookup = (key: string) => any;
type Budget = { left: number; chars: number };
type Eval = (lookup: Lookup, budget: Budget) => any;
const own = (obj: any, key: string) =>
  obj != null && Object.hasOwn(obj, key) ? obj[key] : null;
const maxItems = 16384,
  maxChars = 131072;
function limit(msg = "Expression exceeds the evaluation limit"): never {
  throw Error(msg);
}
function charge(fuel: Budget, work = 1) {
  if ((fuel.left -= work) < 0) limit();
}
const weights = new WeakMap<any[], number>();
function size(v: any[], depth = 0): number {
  if (depth > 32 || v.length > maxItems) limit();
  const cached = weights.get(v);
  if (cached !== undefined) return cached;
  let total = v.length;
  for (const item of v) {
    if (Array.isArray(item)) total += size(item, depth + 1);
    if (total > maxItems) limit();
  }
  weights.set(v, total);
  return total;
}
function checked(v: any, fuel: Budget) {
  charge(fuel);
  if (
    typeof v === "string" &&
    (v.length > maxChars || (fuel.chars -= v.length) < 0)
  )
    limit();
  if (Array.isArray(v)) {
    charge(fuel, size(v));
  }
  return v;
}
const units: Record<string, number> = {
  year: 31536000000,
  month: 2592000000,
  week: 604800000,
  day: 86400000,
  hour: 3600000,
  minute: 60000,
  second: 1000,
};
const short: Record<string, string> = {
  y: "year",
  M: "month",
  w: "week",
  d: "day",
  h: "hour",
  m: "minute",
  s: "second",
};
// Retain components until the interval is applied. A calendar day can span
// 23 or 25 hours and a month is relative to its starting date.
const parts = [
  "year",
  "month",
  "week",
  "day",
  "hour",
  "minute",
  "second",
  "millisecond",
];
export class Interval {
  constructor(readonly amounts: number[]) {}
  scale(factor: number) {
    return new Interval(this.amounts.map((x) => x * factor));
  }
  combine(other: Interval, sign: number) {
    return new Interval(
      this.amounts.map((x, i) => x + sign * other.amounts[i]),
    );
  }
  valueOf() {
    const now = new Date();
    return +offset(now, this, 1) - +now;
  }
  toString() {
    return (
      this.amounts
        .map((x, i) =>
          x ? x + " " + parts[i] + (Math.abs(x) === 1 ? "" : "s") : "",
        )
        .filter(Boolean)
        .join(" ") || "0 seconds"
    );
  }
}
function interval(n: number, unit: string) {
  return new Interval(parts.map((k) => (k === unit ? n : 0)));
}
function duration(x: any) {
  if (x instanceof Interval) return x;
  const source = String(x).trim();
  const single = source.match(
    /^([+-]?\d+(?:\.\d+)?)\s*(ms|y|M|d|w|h|m|s|year|month|day|week|hour|minute|second|millisecond)s?$/,
  );
  if (single)
    return interval(
      Number(single[1]),
      single[2] === "ms" ? "millisecond" : short[single[2]] || single[2],
    );
  const iso = source.match(
    /^P(?:(\d+)Y)?(?:(\d+)M)?(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+(?:\.\d+)?)S)?)?$/,
  );
  if (!iso || !iso.slice(1).some(Boolean)) return null;
  const amounts = parts.map((_, i) => Number(iso[i + 1] || 0));
  amounts[7] = Math.round((amounts[6] % 1) * 1000);
  amounts[6] = Math.trunc(amounts[6]);
  return new Interval(amounts);
}
const two = (x: number) => String(x).padStart(2, "0");
function fields(d: Date) {
  return {
    year: d.getFullYear(),
    month: d.getMonth() + 1,
    day: d.getDate(),
    hour: d.getHours(),
    minute: d.getMinutes(),
    second: d.getSeconds(),
    millisecond: d.getMilliseconds(),
  };
}
const monthLong = new Intl.DateTimeFormat("en", { month: "long" }),
  monthShort = new Intl.DateTimeFormat("en", { month: "short" }),
  dayShort = new Intl.DateTimeFormat("en", { weekday: "short" }),
  dayLong = new Intl.DateTimeFormat("en", { weekday: "long" });
function format(d: Date, pattern = "YYYY-MM-DD") {
  const v = fields(d),
    dict: Record<string, string | number> = {
      YYYY: v.year,
      YY: String(v.year).slice(-2),
      MMMM: monthLong.format(d),
      MMM: monthShort.format(d),
      M: v.month,
      MM: two(v.month),
      DD: two(v.day),
      D: v.day,
      ddd: dayShort.format(d),
      dddd: dayLong.format(d),
      HH: two(v.hour),
      H: v.hour,
      hh: two(v.hour % 12 || 12),
      h: v.hour % 12 || 12,
      mm: two(v.minute),
      ss: two(v.second),
      A: v.hour < 12 ? "AM" : "PM",
    };
  if (pattern.length > 256) limit();
  return pattern.replace(
    /\[[^\]]*\]|YYYY|YY|MMMM|MMM|MM|M|DD|D|dddd|ddd|HH|H|hh|h|mm|ss|A/g,
    (t) => (t[0] === "[" ? t.slice(1, -1) : String(dict[t])),
  );
}
function asDate(x: any) {
  if (x instanceof Date) return x;
  if (typeof x !== "string" || !/^\d{4}-\d\d-\d\d(?:[T ]\d\d:\d\d.*)?$/.test(x))
    return null;
  const d = new Date(x.length === 10 ? x + "T00:00:00" : x.replace(" ", "T"));
  return Number.isFinite(+d) ? d : null;
}
function midnight(x: Date) {
  return new Date(x.getFullYear(), x.getMonth(), x.getDate());
}
function offset(d: Date, by: Interval, sign: number) {
  const copy = new Date(d);
  const [years, months, weeks, days, hours, minutes, seconds, ms] =
    by.amounts.map((n) => n * sign);
  if (years) copy.setFullYear(copy.getFullYear() + years);
  if (months) copy.setMonth(copy.getMonth() + months);
  if (weeks || days) copy.setDate(copy.getDate() + weeks * 7 + days);
  if (hours) copy.setHours(copy.getHours() + hours);
  if (minutes) copy.setMinutes(copy.getMinutes() + minutes);
  if (seconds) copy.setSeconds(copy.getSeconds() + seconds);
  if (ms) copy.setMilliseconds(copy.getMilliseconds() + ms);
  if (!Number.isFinite(+copy)) throw Error("Invalid date");
  return copy;
}
function isMapping(value: any) {
  if (!value || typeof value !== "object") return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}
export function truthy(value: any): boolean {
  if (Array.isArray(value)) return value.length > 0;
  if (value instanceof Interval) return value.amounts.some(Boolean);
  if (isMapping(value)) return Object.keys(value).length > 0;
  return !!value;
}
export class Tag {
  constructor(readonly value: string) {}
  matches(query: unknown) {
    const tag = this.toString().toLowerCase(),
      prefix = "#" + String(query).replace(/^#/, "").toLowerCase();
    return tag === prefix || tag.startsWith(prefix + "/");
  }
  toString() {
    return "#" + this.value.replace(/^#/, "");
  }
}
export class Ref {
  constructor(
    public path: string,
    public display: string,
    public image = false,
  ) {}
  toString() {
    return this.display;
  }
}
export class VaultFile {
  [k: string]: any;
  constructor(fields: Record<string, any>) {
    Object.assign(this, fields);
  }
  toString() {
    return this.path;
  }
}
export function renderValue(v: any): string {
  if (v == null) return "";
  if (v instanceof Tag) return v.toString();
  if (v instanceof Pattern) return "[pattern]";
  if (v instanceof Date)
    return format(
      v,
      +v === +midnight(v) ? "YYYY-MM-DD" : "YYYY-MM-DD HH:mm:ss",
    );
  if (v instanceof Interval || v instanceof Ref || v instanceof VaultFile)
    return v.toString();
  if (Array.isArray(v)) {
    let text = "";
    for (const item of v) {
      if (text.length > maxChars) limit();
      text += (text ? ", " : "") + renderValue(item);
    }
    return text;
  }
  return typeof v === "object" ? JSON.stringify(v) : String(v);
}
export function compare(a: any, b: any) {
  if (a instanceof Date || b instanceof Date) {
    const x = asDate(a),
      y = asDate(b);
    if (x && y) return +x - +y;
  }
  if (a instanceof Interval || b instanceof Interval) return +a - +b;
  return typeof a === "number" && typeof b === "number"
    ? a - b
    : renderValue(a).localeCompare(renderValue(b), undefined, {
        numeric: true,
        sensitivity: "base",
      });
}
function linkPath(x: any) {
  return String(
    x instanceof Ref || x instanceof VaultFile ? x.path : renderValue(x),
  )
    .replace(/^!?\[\[|\]\]$/g, "")
    .split("|")[0];
}
function equal(a: any, b: any, l: Lookup): boolean {
  if (a === b || (a == null && b == null)) return true;
  if (a == null || b == null) return false;
  if (a instanceof Tag || b instanceof Tag) return String(a) === String(b);
  if (Array.isArray(a) && Array.isArray(b))
    return a.length === b.length && a.every((x, i) => equal(x, b[i], l));
  if (a instanceof Interval || b instanceof Interval) {
    const x = duration(a),
      y = duration(b);
    return !!x && !!y && +x === +y;
  }
  if (
    a instanceof Ref ||
    b instanceof Ref ||
    a instanceof VaultFile ||
    b instanceof VaultFile
  ) {
    const key = (x: any) => l("@file:" + linkPath(x))?.path || linkPath(x);
    return key(a) === key(b);
  }
  if (
    a instanceof Date ||
    b instanceof Date ||
    a instanceof Interval ||
    b instanceof Interval
  )
    return compare(a, b) === 0;
  return false;
}
const numeric = (v: any) => {
  const n = Number(v);
  if (!Number.isFinite(n)) throw Error("Expected a finite number");
  return n;
};
function operation(op: string, a: any, b: any, l: Lookup) {
  switch (op) {
    case "==":
      return equal(a, b, l);
    case "!=":
      return !equal(a, b, l);
    case ">":
      return a != null && b != null && compare(a, b) > 0;
    case ">=":
      return a != null && b != null && compare(a, b) >= 0;
    case "<":
      return a != null && b != null && compare(a, b) < 0;
    case "<=":
      return a != null && b != null && compare(a, b) <= 0;
    case "+":
    case "-": {
      const sign = op === "+" ? 1 : -1,
        x = asDate(a),
        y = asDate(b);
      if (x && y && sign === -1) return interval(+x - +y, "millisecond");
      if (x) {
        const by = duration(b);
        if (by) return offset(x, by, sign);
      }
      if (a instanceof Interval && b instanceof Interval)
        return a.combine(b, sign);
      if (op === "+" && Array.isArray(a) && Array.isArray(b))
        return [...a, ...b];
      if (
        op === "+" &&
        (typeof a === "string" ||
          typeof b === "string" ||
          a instanceof Ref ||
          b instanceof Ref)
      )
        return renderValue(a) + renderValue(b);
      return a == null || b == null ? null : numeric(a) + sign * numeric(b);
    }
    case "*":
    case "/":
    case "%": {
      if (a == null || b == null) return null;
      const x = numeric(a),
        y = numeric(b);
      if (op !== "*" && y === 0) throw Error("Division by zero");
      if (a instanceof Interval && !(b instanceof Interval) && op !== "%")
        return a.scale(op === "*" ? y : 1 / y);
      return op === "*" ? x * y : op === "/" ? x / y : x % y;
    }
  }
}
function get(obj: any, key: string) {
  if (obj == null || obj instanceof Pattern) return null;
  if (
    obj instanceof Date ||
    (asDate(obj) &&
      [
        "year",
        "month",
        "day",
        "hour",
        "minute",
        "second",
        "millisecond",
      ].includes(key))
  )
    return own(fields(asDate(obj)!), key);
  if (obj instanceof VaultFile && key === "file") return obj;
  if (obj instanceof Interval) {
    const unit = key.toLowerCase().replace(/s$/, "");
    if (unit === "millisecond") return +obj;
    if (!Object.hasOwn(units, unit)) return null;
    const now = new Date(),
      end = offset(now, obj, 1);
    if (unit === "month" || unit === "year") {
      const months =
        (end.getFullYear() - now.getFullYear()) * 12 +
        end.getMonth() -
        now.getMonth();
      const anchor = offset(now, interval(months, "month"), 1);
      const adjacent = offset(
        now,
        interval(months + (end < anchor ? -1 : 1), "month"),
        1,
      );
      return (
        (months + (+end - +anchor) / Math.abs(+adjacent - +anchor)) /
        (unit === "year" ? 12 : 1)
      );
    }
    const correction =
      unit === "day" || unit === "week"
        ? (end.getTimezoneOffset() - now.getTimezoneOffset()) * 60000
        : 0;
    return (+end - +now - correction) / units[unit];
  }
  if (obj instanceof Tag) return get(obj.toString(), key);
  if ((typeof obj === "string" || Array.isArray(obj)) && key === "length")
    return obj.length;
  if (["__proto__", "prototype", "constructor"].includes(key)) return null;
  return own(obj, key);
}
class Pattern {
  re: RE2JS;
  constructor(
    str: string,
    public global: boolean,
    flags: string,
  ) {
    if (str.length > 500) limit("Pattern is too long");
    this.re = RE2JS.compile(
      str,
      (flags.includes("i") ? RE2JS.CASE_INSENSITIVE : 0) |
        (flags.includes("m") ? RE2JS.MULTILINE : 0) |
        (flags.includes("s") ? RE2JS.DOTALL : 0),
    );
    if (this.re.programSize() > 2048) limit();
  }
}
function call(
  obj: any,
  name: string,
  args: any[],
  l: Lookup,
  fuel: Budget,
  global = false,
): any {
  const [a, b] = args;
  if (global) {
    switch (name) {
      case "list":
        return Array.isArray(a) ? a : [a];
      case "min":
      case "max": {
        const nums = args
          .flat()
          .filter((n) => n != null)
          .map(numeric);
        if (!nums.length) return null;
        return name === "min" ? Math.min(...nums) : Math.max(...nums);
      }
      case "today":
        return midnight(new Date());
      case "now":
        return new Date();
      case "date":
        return asDate(a);
      case "duration":
        return duration(a);
      case "random":
        return Math.random();
      case "number":
        return a == null
          ? null
          : numeric(typeof a === "string" ? parseFloat(a) : a);
      case "string":
        return renderValue(a);
      case "escapeHTML":
        return renderValue(a)
          .replaceAll("&", "&amp;")
          .replaceAll("<", "&lt;")
          .replaceAll(">", "&gt;")
          .replaceAll('"', "&quot;")
          .replaceAll("'", "&#39;");
      case "file":
        return l("@file:" + linkPath(a));
      case "link":
      case "image": {
        const path = linkPath(a);
        return new Ref(
          path,
          b == null
            ? a instanceof VaultFile
              ? a.name
              : renderValue(a)
                  .replace(/^!?\[\[|\]\]$/g, "")
                  .split("|")
                  .at(-1) || path
            : renderValue(b),
          name === "image",
        );
      }
      default:
        throw Error("Unsupported function " + name);
    }
  }
  const str = () => renderValue(obj);
  if (obj instanceof Pattern && !["matches", "test"].includes(name))
    throw Error("Use matches with a regular expression");
  if (name === "isEmpty")
    return (
      obj == null ||
      obj === "" ||
      (Array.isArray(obj) && obj.length === 0) ||
      (isMapping(obj) && Object.keys(obj).length === 0)
    );
  if (name === "isTruthy") return truthy(obj);
  if (name === "isType")
    return (
      String(a).toLowerCase() ===
      (obj instanceof Tag
        ? "string"
        : obj instanceof Pattern
          ? "regexp"
          : obj == null
            ? "null"
            : Array.isArray(obj)
              ? "list"
              : obj instanceof Ref
                ? "link"
                : obj instanceof VaultFile
                  ? "file"
                  : obj instanceof Interval
                    ? "duration"
                    : asDate(obj)
                      ? "date"
                      : typeof obj)
    );
  if (name === "toString") return str();
  if (obj == null) return null;
  const d = asDate(obj);
  if (d) {
    if (name === "date") return midnight(d);
    if (name === "format") return format(d, a);
    if (name === "time") return format(d, "HH:mm:ss");
    if (name === "relative") {
      const diff = +d - Date.now();
      const unit =
        Object.keys(units).find((k) => Math.abs(diff) >= units[k]) || "second";
      return new Intl.RelativeTimeFormat("en", { numeric: "auto" }).format(
        Math.round(diff / units[unit]),
        unit as Intl.RelativeTimeFormatUnit,
      );
    }
  }
  switch (name) {
    case "asFile":
      return l("@file:" + linkPath(obj));
    case "asLink":
      return call(null, "link", [obj, a], l, fuel, true);
    case "linksTo": {
      const target = l("@file:" + linkPath(obj)),
        other = l("@file:" + linkPath(a));
      return !!target && target.path === other?.path;
    }
    case "hasLink": {
      const f = obj instanceof VaultFile ? obj : l("@file:" + linkPath(obj));
      return !!f?.links?.some((x: any) => equal(x, a, l));
    }
    case "hasProperty":
      return Object.hasOwn(obj.properties || {}, String(a));
    case "hasTag":
      return args.some((x) => obj.tags?.some((t: Tag) => t.matches(x)));
    case "inFolder": {
      const prefix = renderValue(a).replace(/^\/+|\/+$/g, "");
      return (
        !prefix || obj.folder === prefix || obj.folder?.startsWith(prefix + "/")
      );
    }
    case "contains":
      return Array.isArray(obj)
        ? obj.some((x) => (x instanceof Tag ? x.matches(a) : equal(x, a, l)))
        : !!renderValue(a) &&
            str().toLowerCase().includes(renderValue(a).toLowerCase());
    case "containsAny":
    case "containsAll": {
      const test = (x: any) => {
        charge(fuel, Array.isArray(obj) ? obj.length : 1);
        return call(obj, "contains", [x], l, fuel);
      };
      return name === "containsAny"
        ? args.flat().some(test)
        : args.flat().every(test);
    }
    case "startsWith":
      return str().startsWith(renderValue(a));
    case "endsWith":
      return str().endsWith(renderValue(a));
    case "lower":
      return str().toLowerCase();
    case "upper":
      return str().toUpperCase();
    case "title":
      return str().replace(
        /\p{L}[\p{L}\p{M}]*/gu,
        (w) => w[0].toUpperCase() + w.slice(1).toLowerCase(),
      );
    case "trim":
      return str().trim();
    case "length":
      return obj.length ?? 0;
    case "slice":
      return Array.isArray(obj) ? obj.slice(a, b) : str().slice(a, b);
    case "repeat": {
      const n = numeric(a),
        s = str();
      if (n < 0 || s.length * n > maxChars) limit();
      return s.repeat(n);
    }
    case "replace": {
      const s = str(),
        by = renderValue(b);
      if ((s.length + 1) * (by.length + 1) > maxChars) limit();
      if (a instanceof Pattern) {
        if ((s.length + 1) * a.re.programSize() > 2e6 || s.length > 4096)
          limit();
        const m = a.re.matcher(s);
        return a.global ? m.replaceAll(by) : m.replaceFirst(by);
      }
      return renderValue(a) ? s.split(renderValue(a)).join(by) : s;
    }
    case "split": {
      const s = str();
      if (a instanceof Pattern) {
        if ((s.length + 1) * a.re.programSize() > 2e6) limit();
        return a.re.split(s, b);
      }
      return s.split(renderValue(a), b);
    }
    case "matches":
    case "test": {
      if (obj instanceof Tag && name === "matches") return obj.matches(a);
      if (!(obj instanceof Pattern)) throw Error("Expected a pattern");
      const s = renderValue(a);
      if ((s.length + 1) * obj.re.programSize() > 2e6) limit();
      return obj.re.test(s);
    }
    case "toFixed":
      return numeric(obj).toFixed(a);
    case "round": {
      const scale = 10 ** Math.max(-12, Math.min(12, numeric(a ?? 0)));
      return Math.round(numeric(obj) * scale) / scale;
    }
    case "abs":
      return Math.abs(numeric(obj));
    case "ceil":
      return Math.ceil(numeric(obj));
    case "floor":
      return Math.floor(numeric(obj));
    case "reverse":
      return Array.isArray(obj)
        ? obj.slice().reverse()
        : [...str()].reverse().join("");
    case "keys":
      return Object.keys(obj);
    case "values":
      return Object.values(obj);
    case "isNumber":
      return typeof obj === "number";
  }
  if (Array.isArray(obj))
    switch (name) {
      case "sort":
        return obj.slice().sort(compare);
      case "unique": {
        const seen = new Set();
        return obj.filter((x) => {
          const key = typeof x + ":" + renderValue(x);
          if (seen.has(key)) return false;
          seen.add(key);
          return true;
        });
      }
      case "flat":
        return obj.flat(Infinity);
      case "earliest":
      case "latest": {
        let best: Date | null = null;
        for (const value of obj) {
          const d = asDate(value);
          if (d && (!best || (name === "earliest" ? d < best : d > best)))
            best = d;
        }
        return best;
      }
      case "join": {
        const sep = renderValue(a);
        if (obj.length * sep.length > maxChars) limit();
        let out = "";
        for (let i = 0; i < obj.length; i++) {
          out += (i ? sep : "") + renderValue(obj[i]);
          if (out.length > maxChars) limit();
        }
        return out;
      }
      case "mean":
      case "sum":
      case "median":
      case "min":
      case "max":
      case "stddev": {
        const nums = obj.filter((x) => typeof x === "number");
        if (!nums.length) return null;
        const total = nums.reduce((acc, n) => acc + n, 0),
          mean = total / nums.length;
        if (name === "sum") return total;
        if (name === "mean") return mean;
        if (name === "min") return Math.min(...nums);
        if (name === "max") return Math.max(...nums);
        if (name === "stddev")
          return Math.sqrt(
            nums.reduce((s, n) => s + (n - mean) ** 2, 0) / nums.length,
          );
        nums.sort((a, b) => a - b);
        return (
          (nums[Math.floor(nums.length / 2)] +
            nums[Math.floor((nums.length - 1) / 2)]) /
          2
        );
      }
    }
  throw Error("Unsupported function " + name);
}
const precedence: Record<string, number> = {
  "||": 1,
  "&&": 2,
  "==": 3,
  "!=": 3,
  ">": 4,
  "<": 4,
  ">=": 4,
  "<=": 4,
  "+": 5,
  "-": 5,
  "*": 6,
  "/": 6,
  "%": 6,
};
const re =
  /"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|\d+(?:\.\d+)?|[\p{L}_][\p{L}_\d]*|==|!=|>=|<=|&&|\|\||\S/uy;
function tokenize(text: string) {
  if (text.length > 8192) limit("Expression is too long");
  const out: string[] = [];
  let i = 0;
  while (i < text.length) {
    if (out.length >= 512) limit("Too many tokens");
    if (/\s/.test(text[i])) {
      i++;
      continue;
    }
    if (
      text[i] === "/" &&
      (!i ||
        !out.length ||
        ["(", "[", ",", "!"].includes(out.at(-1)!) ||
        Object.hasOwn(precedence, out.at(-1)!))
    ) {
      const result = text.slice(i).match(/^\/(?:[^/\\\n]|\\.)+\/[gims]*/);
      if (result) {
        out.push(result[0]);
        i += result[0].length;
        continue;
      }
    }
    re.lastIndex = i;
    const m = re.exec(text);
    if (!m) throw Error("Invalid expression");
    out.push(m[0]);
    i = re.lastIndex;
  }
  return out;
}
export function compile(text: string): (l: Lookup) => any {
  const parts = tokenize(text);
  let i = 0,
    depth = 0;
  function peek() {
    return parts[i];
  }
  function take(t?: string) {
    const x = parts[i++];
    if (!x || (t && x !== t))
      throw Error("Expected " + (t || "a value") + " at token " + i);
    return x;
  }
  function args(end: string) {
    const a: Eval[] = [];
    while (peek() !== end) {
      a.push(expr());
      if (peek() !== ",") break;
      take(",");
    }
    take(end);
    return a;
  }
  function expr(level = 1): Eval {
    if (++depth > 48) limit("Formula nesting too deep");
    const t = take();
    let left: Eval;
    if (t === "(") {
      left = expr();
      take(")");
    } else if (t === "[") {
      const vals = args("]");
      left = (l, b) =>
        checked(
          vals.map((f) => f(l, b)),
          b,
        );
    } else if (t === "!" || t === "-" || t === "+") {
      const f = expr(7);
      left = (l, b) =>
        t === "!" ? !truthy(f(l, b)) : numeric(f(l, b)) * (t === "-" ? -1 : 1);
    } else if (/^[\d"']/.test(t) || ["null", "false", "true"].includes(t)) {
      if ((t[0] === "'" || t[0] === '"') && t.length < 2)
        throw Error("Unclosed string");
      const value =
        t[0] === "'" ? t.slice(1, -1).replace(/\\(.)/g, "$1") : JSON.parse(t);
      left = () => value;
    } else if (t.startsWith("/") && t.length > 1) {
      const pos = t.lastIndexOf("/"),
        flags = t.slice(pos + 1),
        pat = new Pattern(t.slice(1, pos), flags.includes("g"), flags);
      left = () => pat;
    } else if (!/^[\p{L}_]/u.test(t)) throw Error("Unexpected token " + t);
    else if (peek() === "(") {
      take("(");
      const fs = args(")");
      if (t === "if") {
        if (fs.length < 2 || fs.length > 3)
          throw Error("if expects two or three arguments");
        left = (l, b) =>
          truthy(fs[0](l, b)) ? fs[1](l, b) : (fs[2]?.(l, b) ?? null);
      } else
        left = (l, b) =>
          checked(
            call(
              null,
              t,
              fs.map((f) => f(l, b)),
              l,
              b,
              true,
            ),
            b,
          );
    } else if (
      ["file", "note", "formula"].includes(t) &&
      peek() === "[" &&
      /^["']/.test(parts[i + 1]) &&
      parts[i + 2] === "]"
    ) {
      take("[");
      const key = take();
      take("]");
      const name =
        t + "." + (key[0] === '"' ? JSON.parse(key) : key.slice(1, -1));
      left = (l, b) => checked(l(name), b);
    } else if (
      ["file", "note", "formula"].includes(t) &&
      peek() === "." &&
      parts[i + 2] !== "("
    ) {
      take(".");
      const name = t + "." + take();
      left = (l, b) => checked(l(name), b);
    } else left = (l, b) => checked(l(t), b);
    while (peek() === "." || peek() === "[") {
      const base: Eval = left;
      if (take() === "[") {
        const index = expr();
        take("]");
        left = (l, b) => checked(get(base(l, b), String(index(l, b))), b);
        continue;
      }
      const name = take();
      if (peek() !== "(") {
        left = (l, b) => checked(get(base(l, b), name), b);
        continue;
      }
      take("(");
      const fs = args(")");
      if (["map", "filter", "reduce"].includes(name)) {
        if (fs.length !== (name === "reduce" ? 2 : 1))
          throw Error(
            name +
              " expects " +
              (name === "reduce"
                ? "an expression and an initial value"
                : "one expression"),
          );
        left = (l, b) => {
          const list = base(l, b);
          if (isMapping(list) && name !== "reduce") {
            const keys = Object.keys(list);
            if (keys.length > maxItems) limit();
            charge(b, keys.length);
            const mapped: any[] = [],
              filtered: Record<string, unknown> = Object.create(null);
            for (const key of keys) {
              const v = list[key];
              const result = fs[0](
                (k) => (k === "key" ? key : k === "value" ? v : l(k)),
                b,
              );
              if (name === "map") mapped.push(result);
              else if (truthy(result)) filtered[key] = v;
            }
            return checked(name === "map" ? mapped : filtered, b);
          }
          if (!Array.isArray(list)) return null;
          charge(b, list.length);
          let acc = fs[1]?.(l, b) ?? null;
          const out: any[] = [];
          for (let j = 0; j < list.length; j++) {
            const item = list[j];
            const result = fs[0](
              (k) =>
                k === "value"
                  ? item
                  : k === "index"
                    ? j
                    : k === "acc" && name === "reduce"
                      ? acc
                      : l(k),
              b,
            );
            if (name === "reduce") acc = result;
            else if (name === "map") out.push(result);
            else if (truthy(result)) out.push(item);
          }
          return checked(name === "reduce" ? acc : out, b);
        };
      } else
        left = (l, b) =>
          checked(
            call(
              base(l, b),
              name,
              fs.map((f) => f(l, b)),
              l,
              b,
            ),
            b,
          );
    }
    while (Object.hasOwn(precedence, peek()) && precedence[peek()] >= level) {
      const op = take(),
        right = expr(precedence[op] + 1),
        base: Eval = left;
      left = (l, b) => {
        const a = base(l, b);
        if (op === "&&") return truthy(a) && truthy(right(l, b));
        if (op === "||") return truthy(a) || truthy(right(l, b));
        return checked(operation(op, a, right(l, b), l), b);
      };
    }
    depth--;
    return left;
  }
  const fn = expr();
  if (i !== parts.length) throw Error("Unexpected token " + peek());
  return (l) => fn(l, { left: 50000, chars: 1048576 });
}
