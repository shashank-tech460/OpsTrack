import { z } from 'zod';

// Run before schema creation so Zod never probes for eval under the production CSP.
z.config({ jitless: true });
