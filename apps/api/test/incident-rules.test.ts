import { Types } from 'mongoose';
import { expect, it } from 'vitest';
import type { IncidentStatus, TransitionBody } from '@opstrack/contracts';
import { assignmentChange, transitionChange } from '../src/incidents/rules.js';

const actor = new Types.ObjectId();
const other = new Types.ObjectId();
const at = new Date('2026-12-19T05:30:00.000Z');
const resolution = {
  notes: 'Previous fix',
  resolvedAt: new Date('2026-12-19T04:00:00Z'),
  resolvedBy: other,
};
const destinations: TransitionBody[] = [
  { to: 'investigating' },
  { to: 'resolved', notes: 'Fixed' },
  { to: 'closed' },
];
const matrix: [IncidentStatus, string[]][] = [
  ['open', ['investigating', 'resolved']],
  ['investigating', ['resolved']],
  ['resolved', ['investigating', 'closed']],
  ['closed', []],
];

it.each(matrix)('enforces all destinations from %s', (status, allowed) => {
  for (const body of destinations) {
    const current = { status, resolution: status === 'resolved' ? resolution : null };
    const change = () => transitionChange(current, body, actor, at);
    if (allowed.includes(body.to)) {
      expect(change()).toMatchObject({
        fields: { status: body.to },
        event: { type: 'status_changed', detail: { from: status, to: body.to } },
      });
    } else {
      expect(change).toThrow(
        expect.objectContaining({
          details: expect.objectContaining({
            code: status === 'closed' ? 'INCIDENT_CLOSED' : 'INVALID_TRANSITION',
          }),
        }),
      );
    }
  }
});

it('sets and archives resolution at the supplied server time and preserves it on close', () => {
  const resolve = transitionChange(
    { status: 'open', resolution: null },
    { to: 'resolved', notes: 'Fixed' },
    actor,
    at,
  );
  const recorded = { notes: 'Fixed', resolvedAt: at, resolvedBy: actor };
  expect(resolve.fields.resolution).toEqual(recorded);
  expect(resolve.event.detail).toMatchObject({ resolution: recorded });
  const reopen = transitionChange(
    { status: 'resolved', resolution },
    { to: 'investigating' },
    actor,
    at,
  );
  expect(reopen.fields).toEqual({
    status: 'investigating',
    previousResolution: resolution,
    resolution: null,
  });
  expect(reopen.event.detail).toMatchObject({ previousResolution: resolution });
  const close = transitionChange({ status: 'resolved', resolution }, { to: 'closed' }, actor, at);
  expect(close.fields).toEqual({ status: 'closed', closedAt: at });
});

it('enforces ownership, assignment conflicts and terminal-state restrictions', () => {
  const claim = { action: 'claim' } as const;
  const release = { action: 'release' } as const;
  const unassigned = { status: 'open', assigneeId: null } as const;
  const assigned = { status: 'resolved', assigneeId: other } as const;
  expect(assignmentChange(unassigned, claim, actor, 'member').fields).toEqual({
    assigneeId: actor,
  });
  expect(assignmentChange(assigned, release, other, 'member').fields).toEqual({ assigneeId: null });
  expect(assignmentChange(assigned, release, actor, 'admin').fields).toEqual({ assigneeId: null });
  expect(() => assignmentChange(assigned, claim, actor, 'admin')).toThrow(
    expect.objectContaining({
      details: expect.objectContaining({ code: 'ASSIGNMENT_CONFLICT' }),
    }),
  );
  expect(() => assignmentChange(unassigned, release, actor, 'member')).toThrow(
    expect.objectContaining({
      details: expect.objectContaining({ code: 'ASSIGNMENT_CONFLICT' }),
    }),
  );
  expect(() => assignmentChange(assigned, release, actor, 'member')).toThrow(
    expect.objectContaining({
      details: expect.objectContaining({ code: 'FORBIDDEN' }),
    }),
  );
  expect(() =>
    assignmentChange({ ...assigned, status: 'closed' }, release, actor, 'admin'),
  ).toThrow(
    expect.objectContaining({ details: expect.objectContaining({ code: 'INCIDENT_CLOSED' }) }),
  );
});
