const number = new Intl.NumberFormat('en-US');

export function textLength({
  minLength,
  maxLength,
}: {
  minLength: number | null;
  maxLength: number | null;
}) {
  if (minLength === null || maxLength === null) {
    throw new Error('Expected a text schema with minimum and maximum lengths.');
  }
  const min = number.format(minLength);
  const max = number.format(maxLength);
  return { hint: `${min}–${max} characters.`, instruction: `${min} to ${max} characters.` };
}
