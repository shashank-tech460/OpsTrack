const utcDateTime = new Intl.DateTimeFormat(undefined, {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: 'UTC',
});

export function DateTime({ value }: { value: string }) {
  return <time dateTime={value}>{utcDateTime.format(new Date(value))} UTC</time>;
}
