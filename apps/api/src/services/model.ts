import mongoose from 'mongoose';
import type { Connection, Model, Types } from 'mongoose';
import { normalizeKey, serviceNameBodySchema } from '@opstrack/contracts';
import type { Service } from '@opstrack/contracts';

type ServiceFields = {
  name: string;
  nameKey: string;
  createdBy: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
};

const serviceModelSchema = new mongoose.Schema<ServiceFields>(
  {
    name: {
      type: String,
      required: true,
      trim: true,
      validate: (value: string) => serviceNameBodySchema.shape.name.safeParse(value).success,
    },
    nameKey: { type: String, required: true },
    createdBy: { type: mongoose.Schema.Types.ObjectId, required: true },
  },
  {
    collection: 'services',
    timestamps: true,
    versionKey: false,
    collation: { locale: 'simple' },
    autoIndex: false,
  },
);
serviceModelSchema.index({ nameKey: 1 }, { unique: true });

export type Services = Model<ServiceFields>;

export function serviceModel(connection: Connection): Services {
  return connection.model<ServiceFields>('Service', serviceModelSchema);
}

export function serviceName(name: string) {
  return { name, nameKey: normalizeKey(name) };
}

export function serviceDto(service: ServiceFields & { _id: Types.ObjectId }): Service {
  return {
    id: service._id.toHexString(),
    name: service.name,
    createdAt: service.createdAt.toISOString(),
    updatedAt: service.updatedAt.toISOString(),
  };
}
