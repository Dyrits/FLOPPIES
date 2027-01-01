/** One way of writing each number: GCD has "30 [471]", others "1/2" and "1,000,000". */
export const clean = (n: string) => {
  // A number that isn't printed on the book is in brackets: the first Earth One graphic novels are "[1]".
  const t = n.trim().toLowerCase().replace(/^\[(\d+)\]/, '$1').replace(/(?<=.)\s*[[(].*$/, '').replace(/,/g, '').replace(/^0+(?=\d)/, '');
  return t === '1/2' || t === '0.5' || t === '.5' ? '½' : t;
};
/** The number of an issue as the timeline matches it. One without a number counts as #1. */
export const numberOf = (i: { number: string }) => (i.number === '[nn]' ? '1' : clean(i.number));

/** What was typed, such as "1-6, 8, 12+", in its separate pieces: "1-6", "8" and "12+". */
export const bits = (text: string) => text.replace(/(?<=\d),(?=\d{3}\b)/g, '').replace(/\s*[-–]\s*/g, '-').split(/[,;\s]+/).filter(Boolean);

/** "1 2 3 5" as "1–3, 5". */
export function ranges(numbers: string[]) {
  const out: string[] = [];
  for (let i = 0; i < numbers.length; i++) {
    let j = i;
    while (j + 1 < numbers.length && /^\d+$/.test(numbers[j]!) && Number(numbers[j + 1]) === Number(numbers[j]) + 1) j++;
    out.push(j > i ? `${numbers[i]}–${numbers[j]}` : numbers[i]!);
    i = j;
  }
  return out.join(', ');
}

/** A reading order from just after the furthest one read, followed by what was left behind. */
export function fromFurthestRead<T>(list: T[], read: (item: T) => unknown): T[] {
  const cut = list.findLastIndex(read) + 1;
  return [...list.slice(cut), ...list.slice(0, cut)];
}

/** "1-3, 5" as single numbers, without knowing the series. `from` is set when it ends in a plus: everything from there on. */
export function expand(text: string): { numbers: string[]; from?: string } | { wrong: string } {
  const numbers: string[] = [];
  let from: string | undefined;
  for (const bit of bits(text)) {
    const m = /^#?([^-+#]+)(?:-#?([^-+#]+)|(\+))?$/.exec(bit);
    from = undefined;
    if (!m) return { wrong: `${bit} is not an issue number.` };
    const [, a, b, plus] = m;
    if (plus) from = a!;
    if (!b) { numbers.push(a!); continue; }
    if (!/^\d+$/.test(a!) || !/^\d+$/.test(b) || Number(b) - Number(a) > 1500) return { wrong: `Write ${bit} one by one.` };
    if (Number(b) < Number(a)) return { wrong: `${bit} runs backwards.` };
    for (let n = Number(a); n <= Number(b); n++) numbers.push(String(n));
  }
  return { numbers: [...new Set(numbers)], ...(from && { from }) };
}

export interface Step { part: number; number: string; /** Put there by you. */ added?: 1 }
/** A reading order with other issues in it. Each part says which old one it was, if any, and its numbers, or null when they stay. What stays keeps its place among the other series, and a new issue goes right after the one before it. */
export function rearrange(list: Step[], parts: { from: number | null; numbers: string[] | null }[]): Step[] {
  let out = list.flatMap((s) => { const part = parts.findIndex((p) => p.from === s.part); return part < 0 ? [] : [{ ...s, part }]; });
  parts.forEach(({ numbers }, part) => {
    if (!numbers) return;
    const old = new Map(out.filter((s) => s.part === part).map((s) => [s.number, s]));
    const kept = numbers.filter((n) => old.has(n)).map((n) => old.get(n)!);
    let slot = 0;
    out = out.flatMap((s) => (s.part !== part ? [s] : numbers.includes(s.number) && slot < kept.length ? [kept[slot++]!] : []));
    numbers.forEach((number, i) => {
      if (old.has(number)) return;
      const next = out.findIndex((s) => s.part === part);
      const at = i ? out.findIndex((s) => s.part === part && s.number === numbers[i - 1]) + 1 : next < 0 ? out.length : next;
      out.splice(at, 0, { part, number, added: 1 });
    });
  });
  return out;
}
