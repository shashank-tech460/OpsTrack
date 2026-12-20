const utcDateTime = new Intl.DateTimeFormat(undefined, {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: 'UTC',
});

export function DateTime({ value }: { value: string }) {
  const parts = utcDateTime.formatToParts(new Date(value));
  const timeStart = parts.findIndex((part) => part.type === 'hour' || part.type === 'dayPeriod');
  return (
    <time dateTime={value} title={value}>
      {parts
        .slice(0, timeStart)
        .map((part) => part.value)
        .join('')}
      <span className="whitespace-nowrap">
        {parts
          .slice(timeStart)
          .map((part) => part.value)
          .join('')}{' '}
        UTC
      </span>
    </time>
  );
}
