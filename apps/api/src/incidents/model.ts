import mongoose from 'mongoose';
import type { Connection, Model, Types } from 'mongoose';
import {
  incidentCreateBodySchema,
  incidentEnvironmentSchema,
  incidentSeveritySchema,
  incidentStatusSchema,
  resolutionSchema,
} from '@opstrack/contracts';
import type {
  IncidentCreateBody,
  IncidentEnvironment,
  IncidentSeverity,
  IncidentStatus,
} from '@opstrack/contracts';

export type StoredResolution = { notes: string; resolvedAt: Date; resolvedBy: Types.ObjectId };

export type EventData =
  | { type: 'created' | 'soft_deleted'; detail: Record<string, never> }
  | { type: 'edited'; detail: { fields: (keyof IncidentCreateBody)[] } }
  | {
      type: 'assignment_changed';
      detail: { fromAssigneeId: Types.ObjectId | null; toAssigneeId: Types.ObjectId | null };
    }
  | {
      type: 'status_changed';
      detail: {
        from: IncidentStatus;
        to: IncidentStatus;
        resolution?: StoredResolution;
        previousResolution?: StoredResolution;
      };
    };

export type StoredEvent = EventData & { version: number; at: Date; actorId: Types.ObjectId };

export type IncidentFields = {
  serviceId: Types.ObjectId;
  title: string;
  titleKey: string;
  description: string;
  severity: IncidentSeverity;
  environment: IncidentEnvironment;
  status: IncidentStatus;
  createdBy: Types.ObjectId;
  assigneeId: Types.ObjectId | null;
  resolution: StoredResolution | null;
  previousResolution: StoredResolution | null;
  createdAt: Date;
  updatedAt: Date;
  closedAt: Date | null;
  deletedAt: Date | null;
  deletedBy: Types.ObjectId | null;
  version: number;
  timeline: StoredEvent[];
};

const { ObjectId, Mixed } = mongoose.Schema.Types;

const storedResolutionSchema = new mongoose.Schema<StoredResolution>(
  {
    notes: {
      type: String,
      required: true,
      trim: true,
      validate: (value: string) => resolutionSchema.shape.notes.safeParse(value).success,
    },
    resolvedAt: { type: Date, required: true },
    resolvedBy: { type: ObjectId, required: true },
  },
  { _id: false },
);

const eventSchema = new mongoose.Schema<StoredEvent>(
  {
    version: { type: Number, required: true, min: 1, validate: Number.isSafeInteger },
    at: { type: Date, required: true },
    actorId: { type: ObjectId, required: true },
    type: {
      type: String,
      required: true,
      enum: ['created', 'edited', 'assignment_changed', 'status_changed', 'soft_deleted'],
    },
    // The server builds the event detail for each type from the validated change.
    detail: { type: Mixed, required: true },
  },
  { _id: false, minimize: false },
);

const incidentSchema = new mongoose.Schema<IncidentFields>(
  {
    serviceId: { type: ObjectId, required: true },
    title: {
      type: String,
      required: true,
      trim: true,
      validate: (value: string) => incidentCreateBodySchema.shape.title.safeParse(value).success,
    },
    titleKey: { type: String, required: true },
    description: {
      type: String,
      required: true,
      trim: true,
      validate: (value: string) =>
        incidentCreateBodySchema.shape.description.safeParse(value).success,
    },
    severity: { type: String, required: true, enum: incidentSeveritySchema.options },
    environment: { type: String, required: true, enum: incidentEnvironmentSchema.options },
    status: { type: String, required: true, enum: incidentStatusSchema.options },
    createdBy: { type: ObjectId, required: true },
    assigneeId: { type: ObjectId, default: null },
    resolution: { type: storedResolutionSchema, default: null },
    previousResolution: { type: storedResolutionSchema, default: null },
    createdAt: { type: Date, required: true },
    updatedAt: { type: Date, required: true },
    closedAt: { type: Date, default: null },
    deletedAt: { type: Date, default: null },
    deletedBy: { type: ObjectId, default: null },
    version: { type: Number, required: true, min: 1, validate: Number.isSafeInteger },
    timeline: { type: [eventSchema], required: true },
  },
  { collection: 'incidents', versionKey: false, minimize: false, autoIndex: false },
);

incidentSchema.index({ deletedAt: 1, updatedAt: -1, _id: -1 });
incidentSchema.index({ deletedAt: 1, createdAt: -1, _id: -1 });
incidentSchema.index({ deletedAt: 1, status: 1, updatedAt: -1, _id: -1 });
incidentSchema.index({ deletedAt: 1, serviceId: 1, updatedAt: -1, _id: -1 });
incidentSchema.index({ deletedAt: 1, titleKey: 1 }, { collation: { locale: 'simple' } });
incidentSchema.index({ deletedAt: 1, 'resolution.resolvedAt': 1 });

export const visibleIncident = { deletedAt: null };
export type Incident = IncidentFields & { _id: Types.ObjectId };
export type Incidents = Model<IncidentFields>;

export function incidentModel(connection: Connection): Incidents {
  return connection.model<IncidentFields>('Incident', incidentSchema);
}
