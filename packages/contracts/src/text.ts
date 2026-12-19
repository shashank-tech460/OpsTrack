import { z } from 'zod';

export const unicodeTextSchema = z
  .string()
  .regex(/^\P{Surrogate}*$/u, 'Use well-formed Unicode text.');
