import { z } from 'zod';

// The deployed browser CSP disallows Zod's optional dynamic-code probe.
z.config({ jitless: true });
