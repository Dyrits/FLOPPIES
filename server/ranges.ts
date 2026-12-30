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
