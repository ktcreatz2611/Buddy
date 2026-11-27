/**
 * Central application configuration loaded from environment variables.
 * Avoids throwing during Next.js build-time static analysis when env vars
 * are injected only at runtime.
 */
export const config = {
  database: {
    get url(): string {
      const value = process.env.DATABASE_URL;
      if (!value) throw new Error('DATABASE_URL environment variable is not set');
      return value;
    },
  },
  redis: {
    url: process.env.REDIS_URL || 'redis://localhost:6379',
  },
  auth: {
    get secret(): string {
      const value = process.env.AUTH_SECRET || process.env.NEXTAUTH_SECRET;
      if (!value) throw new Error('AUTH_SECRET environment variable is not set');
      return value;
    },
    url: process.env.AUTH_URL || process.env.NEXTAUTH_URL || 'http://localhost:3000',
  },
  encryption: {
    get key(): string {
      const value = process.env.ENCRYPTION_KEY;
      if (!value) throw new Error('ENCRYPTION_KEY environment variable is not set');
      return value;
    },
  },
  search: {
    searxngUrl: process.env.SEARXNG_URL || '',
  },
  uploads: {
    maxFileBytes: 50 * 1024 * 1024,
  },
  app: {
    name: 'Buddy',
    description: 'Multi-Provider AI Chat & Research Workspace',
    isProduction: process.env.NODE_ENV === 'production',
  },
} as const;
