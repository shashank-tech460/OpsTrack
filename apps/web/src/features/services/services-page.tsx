import type { Service } from '@opstrack/contracts';
import { Boxes, Pencil, Plus } from 'lucide-react';
import { useLayoutEffect, useRef, useState } from 'react';
import { PageHeader } from '../../components/page-header';
import { ReadError } from '../../components/ui/api-error';
import { Button } from '../../components/ui/button';
import { Card } from '../../components/ui/card';
import { DateTime } from '../../components/ui/date-time';
import { EmptyState } from '../../components/ui/empty-state';
import { Notice } from '../../components/ui/notice';
import { ServiceDialog } from './service-dialog';
import { useServiceCatalog } from './use-service-catalog';

export function ServicesPage() {
  const { state, refresh } = useServiceCatalog();
  const [editing, setEditing] = useState<Service | 'new' | null>(null);
  const [message, setMessage] = useState<string>();
  const add = useRef<HTMLButtonElement>(null);

  const renameTarget = useRef<string | null>(null);
  useLayoutEffect(() => {
    if (!renameTarget.current || state.status === 'loading') return;
    const id = renameTarget.current;
    renameTarget.current = null;
    if (state.status === 'ready' && document.activeElement === add.current) {
      document.getElementById(`rename-${id}`)?.focus();
    }
  }, [state]);

  function saved(service: Service) {
    setMessage(
      editing === 'new' ? `Created ${service.name}.` : `Renamed service to ${service.name}.`,
    );
    renameTarget.current = editing === 'new' ? null : service.id;
    setEditing(null);
    add.current?.focus();
    refresh();
  }

  return (
    <section className="space-y-6">
      <PageHeader
        title="Services"
        description="Manage the service catalog used for incident reporting."
      >
        <Button
          ref={add}
          onBlur={() => {
            renameTarget.current = null;
          }}
          onClick={() => {
            setMessage(undefined);
            setEditing('new');
          }}
        >
          <Plus aria-hidden="true" size={17} />
          Add service
        </Button>
      </PageHeader>
      {message && <Notice kind="success">{message}</Notice>}
      {state.status === 'loading' && <Notice kind="loading">Loading services…</Notice>}
      {state.status === 'error' && (
        <ReadError error={state.error} fallback="Could not load services." retry={refresh} />
      )}
      {state.status === 'ready' &&
        (state.data.length === 0 ? (
          <EmptyState
            icon={Boxes}
            title="No services yet"
            description="Add a service so responders can report incidents against it."
          />
        ) : (
          <Card>
            <table className="records-table">
              <caption className="sr-only">Service catalog</caption>
              <thead>
                <tr>
                  <th scope="col" className="px-4 sm:px-5">
                    Service name
                  </th>
                  <th scope="col" className="hidden w-56 px-4 sm:table-cell">
                    Updated
                  </th>
                  <th scope="col" className="w-27 px-4 text-right sm:w-32 sm:px-5">
                    Actions
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {state.data.map((service) => (
                  <tr key={service.id}>
                    <th scope="row" className="wrap-anywhere px-4 font-semibold sm:px-5">
                      {service.name}
                      <span className="mt-1 block text-xs font-normal text-muted sm:hidden">
                        Updated <DateTime value={service.updatedAt} />
                      </span>
                    </th>
                    <td className="hidden px-4 text-muted sm:table-cell">
                      <DateTime value={service.updatedAt} />
                    </td>
                    <td className="px-2 text-right sm:px-4">
                      <Button
                        id={`rename-${service.id}`}
                        variant="ghost"
                        aria-label={`Rename ${service.name}`}
                        onClick={() => {
                          setMessage(undefined);
                          setEditing(service);
                        }}
                      >
                        <Pencil aria-hidden="true" size={14} />
                        Rename
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        ))}
      {editing && (
        <ServiceDialog
          service={editing === 'new' ? null : editing}
          onSaved={saved}
          onClose={(reload) => {
            setEditing(null);
            if (reload) {
              add.current?.focus();
              refresh();
            }
          }}
        />
      )}
    </section>
  );
}
