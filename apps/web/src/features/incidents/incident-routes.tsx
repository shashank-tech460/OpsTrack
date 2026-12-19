import { useRef } from 'react';
import { Outlet } from 'react-router';

export function IncidentRoutes() {
  const removalNotice = useRef(false);
  return <Outlet context={removalNotice} />;
}
