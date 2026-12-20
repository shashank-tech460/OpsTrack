import mongoose from 'mongoose';
import type { Connection, Model } from 'mongoose';
import { authUserSchema, emailSchema, userRoleSchema } from '@opstrack/contracts';
import type { AuthUser, UserRole } from '@opstrack/contracts';
import { z } from 'zod';
import { hashPassword } from '../password.js';

type User = {
  email: string;
  displayName: string;
  passwordHash: string;
  role: UserRole;
  active: boolean;
  createdAt: Date;
};

const userSchema = new mongoose.Schema<User>(
  {
    email: {
      type: String,
      required: true,
      trim: true,
      lowercase: true,
      validate: (value: string) => emailSchema.safeParse(value).success,
      unique: true,
    },
    displayName: {
      type: String,
      required: true,
      trim: true,
      validate: (value: string) => authUserSchema.shape.displayName.safeParse(value).success,
    },
    passwordHash: { type: String, required: true, select: false },
    role: { type: String, required: true, enum: userRoleSchema.options },
    active: { type: Boolean, required: true, default: true },
  },
  {
    collection: 'users',
    timestamps: { createdAt: true, updatedAt: false },
    toJSON: {
      transform(_document, value) {
        Reflect.deleteProperty(value, 'passwordHash');
      },
    },
  },
);

export type Users = Model<User>;

export function userModel(connection: Connection): Users {
  return connection.model<User>('User', userSchema);
}

const accountInputSchema = z.strictObject({
  email: emailSchema,
  displayName: z.string().trim().min(1).max(80),
  role: userRoleSchema,
  password: z
    .string()
    .min(12)
    .max(128)
    .refine((value) => Array.from(value).length >= 12 && Buffer.byteLength(value, 'utf8') <= 128),
});

export class InvalidAccountError extends Error {}
export class AccountExistsError extends Error {}

export async function provisionAccount(users: Users, input: unknown): Promise<AuthUser> {
  const result = accountInputSchema.safeParse(input);
  if (!result.success) throw new InvalidAccountError('Invalid account details or password length.');

  const { email, displayName, role, password } = result.data;
  const passwordHash = await hashPassword(password);
  try {
    const user = await users.create({ email, displayName, role, passwordHash });
    return publicUser(user);
  } catch (error) {
    if (error instanceof mongoose.mongo.MongoServerError && error.code === 11000) {
      throw new AccountExistsError('An account already exists for this email.');
    }
    throw error;
  }
}

export function publicUser(
  user: Pick<User, 'displayName' | 'email' | 'role'> & { _id: mongoose.Types.ObjectId },
): AuthUser {
  return {
    id: user._id.toHexString(),
    displayName: user.displayName,
    email: user.email,
    role: userRoleSchema.parse(user.role),
  };
}
