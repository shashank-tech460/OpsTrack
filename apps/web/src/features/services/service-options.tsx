import type { Service } from '@opstrack/contracts';

export function ServiceOptions({ services }: { services: readonly Service[] }) {
  return services.map(({ id, name }) => (
    <option key={id} value={id}>
      {name}
    </option>
  ));
}
