// Distributions, and numbers that look random: always the same ones for the
// same place in the same plot, so that nothing jumps while it is moved.
import { Mistake } from "./read";

export type Law = {
  /** Only whole numbers happen. */
  whole: boolean;
  /** How likely a number is, or how close together they are there. */
  density: (x: number) => number;
  /** How likely it is to be at most x. */
  under: (x: number) => number;
  /** The number that it is at most with this likelihood. */
  at: (share: number) => number;
  /** One that happened, from two random numbers, where that is quicker than `at`. */
  drawn?: (u: number, v: number) => number;
};
/** The names of the distributions, and what each is made with when that is left out. */
export const LAWS: Record<string, number[]> = { normaldist: [0, 1], tdist: [1], uniformdist: [0, 1], poissondist: [1], binomialdist: [10, 0.5] };

const LANCZOS = [76.18009172947146, -86.50532032941677, 24.01409824083091, -1.231739572450155, 0.1208650973866179e-2, -0.5395239384953e-5];
function lnGamma(x: number) {
  let sum = 1.000000000190015;
  LANCZOS.forEach((c, i) => (sum += c / (x + 1 + i)));
  return (x + 0.5) * Math.log(x + 5.5) - (x + 5.5) + Math.log((2.5066282746310005 * sum) / x);
}
/** The share of the gamma function above x. */
function gammaAbove(a: number, x: number): number {
  if (x <= 0) return 1;
  const front = Math.exp(-x + a * Math.log(x) - lnGamma(a));
  if (x < a + 1) {
    let [sum, term] = [1 / a, 1 / a];
    for (let n = 1; n < 2000 && Math.abs(term) > 1e-17 * Math.abs(sum); n++) sum += term *= x / (a + n);
    return 1 - sum * front;
  }
  // As a continued fraction, by Lentz's way.
  let b = x + 1 - a;
  let c = 1e300;
  let d = 1 / b;
  let h = d;
  for (let i = 1; i < 2000; i++) {
    const an = -i * (i - a);
    b += 2;
    d = 1 / (an * d + b || 1e-300);
    c = b + an / c || 1e-300;
    h *= d * c;
    if (Math.abs(d * c - 1) < 1e-16) break;
  }
  return front * h;
}
/** The share of the beta function below x. */
function betaBelow(a: number, b: number, x: number): number {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  if (x > (a + 1) / (a + b + 2)) return 1 - betaBelow(b, a, 1 - x);
  let c = 1;
  let d = 1 / (1 - ((a + b) * x) / (a + 1) || 1e-300);
  let h = d;
  for (let m = 1; m < 2000; m++) {
    const was = h;
    for (const k of [(m * (b - m) * x) / ((a + 2 * m - 1) * (a + 2 * m)), (-(a + m) * (a + b + m) * x) / ((a + 2 * m) * (a + 2 * m + 1))]) {
      d = 1 / (1 + k * d || 1e-300);
      c = 1 + k / c || 1e-300;
      h *= d * c;
    }
    if (Math.abs(h / was - 1) < 1e-16) break;
  }
  return (Math.exp(lnGamma(a + b) - lnGamma(a) - lnGamma(b) + a * Math.log(x) + b * Math.log(1 - x)) * h) / a;
}
const normalUnder = (z: number) => (z > 0 ? 1 - gammaAbove(0.5, (z * z) / 2) / 2 : gammaAbove(0.5, (z * z) / 2) / 2);

/** The number where `under` reaches a share, by halving. */
function reached(under: (x: number) => number, share: number, whole: boolean, [from, to]: [number, number]): number {
  if (!(share >= 0 && share <= 1)) return NaN;
  if (share === 0) return from;
  if (share === 1) return to;
  let [low, high] = [Math.max(from, -1), Math.min(to, 1)];
  while (low > from && under(low) >= share) low = Math.max(from, low * 2);
  while (high < to && under(high) < share) high = Math.min(to, high * 2);
  if (whole) {
    [low, high] = [low - 1, high];
    while (high - low > 1) {
      const middle = Math.floor((low + high) / 2);
      if (under(middle) >= share * (1 - 1e-12)) high = middle;
      else low = middle;
    }
    return high;
  }
  for (let i = 0; i < 100 && high - low > 1e-15 * Math.max(1e-3, Math.abs(low)); i++) {
    const middle = (low + high) / 2;
    if (under(middle) >= share) high = middle;
    else low = middle;
  }
  return (low + high) / 2;
}

export function law(name: string, [a, b]: number[]): Law {
  const nowhere = (x: number) => (Number.isNaN(x) ? NaN : 0);
  switch (name) {
    case "normaldist": {
      if (!(b > 0)) break;
      const under = (x: number) => normalUnder((x - a) / b);
      return { whole: false, density: (x) => Math.exp(-(((x - a) / b) ** 2) / 2) / (b * Math.sqrt(2 * Math.PI)), under, at: (p) => a + b * reached(normalUnder, p, false, [-Infinity, Infinity]), drawn: (u, v) => a + b * Math.sqrt(-2 * Math.log(1 - u)) * Math.cos(2 * Math.PI * v) };
    }
    case "tdist": {
      if (!(a > 0)) break;
      const top = Math.exp(lnGamma((a + 1) / 2) - lnGamma(a / 2)) / Math.sqrt(a * Math.PI);
      const under = (x: number) => (x > 0 ? 1 - betaBelow(a / 2, 0.5, a / (a + x * x)) / 2 : betaBelow(a / 2, 0.5, a / (a + x * x)) / 2);
      return { whole: false, density: (x) => top * (1 + (x * x) / a) ** (-(a + 1) / 2), under, at: (p) => reached(under, p, false, [-Infinity, Infinity]) };
    }
    case "uniformdist":
      if (!(a < b)) break;
      return { whole: false, density: (x) => (x >= a && x <= b ? 1 / (b - a) : nowhere(x)), under: (x) => Math.min(1, Math.max(0, (x - a) / (b - a))), at: (p) => (p >= 0 && p <= 1 ? a + p * (b - a) : NaN) };
    case "poissondist": {
      if (!(a > 0)) break;
      const under = (x: number) => (x < 0 ? 0 : gammaAbove(Math.floor(x) + 1, a));
      return { whole: true, density: (x) => (x >= 0 && Number.isInteger(x) ? Math.exp(x * Math.log(a) - a - lnGamma(x + 1)) : nowhere(x)), under, at: (p) => reached(under, p, true, [0, Infinity]) };
    }
    case "binomialdist": {
      if (!(Number.isInteger(a) && a >= 1 && b >= 0 && b <= 1)) break;
      const under = (x: number) => (x < 0 ? 0 : x >= a ? 1 : 1 - betaBelow(Math.floor(x) + 1, a - Math.floor(x), b));
      const density = (x: number) => {
        if (!(x >= 0 && x <= a && Number.isInteger(x))) return nowhere(x);
        if (b === 0 || b === 1) return +(x === a * b);
        return Math.exp(lnGamma(a + 1) - lnGamma(x + 1) - lnGamma(a - x + 1) + x * Math.log(b) + (a - x) * Math.log(1 - b));
      };
      return { whole: true, density, under, at: (p) => reached(under, p, true, [0, a]) };
    }
  }
  const wrong: Record<string, string> = {
    normaldist: "normaldist needs a middle and a spread above 0: normaldist(0, 1).",
    tdist: "tdist needs degrees of freedom above 0: tdist(5).",
    uniformdist: "uniformdist goes from one number to a larger one: uniformdist(0, 1).",
    poissondist: "poissondist needs a mean above 0: poissondist(4).",
    binomialdist: "binomialdist needs a whole number of tries and a chance from 0 to 1: binomialdist(10, 0.5).",
  };
  throw new Mistake(wrong[name]);
}

/** A number from 0 up to 1 for each place `i` of what `key` names. */
export function random(key: string): (i: number) => number {
  let h = 2166136261;
  for (let i = 0; i < key.length; i++) h = Math.imul(h ^ key.charCodeAt(i), 16777619);
  return (i) => {
    let t = (h + Math.imul(i + 1, 0x9e3779b9)) | 0;
    t = Math.imul(t ^ (t >>> 16), 0x21f0aaad);
    t = Math.imul(t ^ (t >>> 15), 0x735a2d97);
    return ((t ^ (t >>> 15)) >>> 0) / 4294967296;
  };
}
