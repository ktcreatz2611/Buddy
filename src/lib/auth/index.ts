import NextAuth from 'next-auth';
import Credentials from 'next-auth/providers/credentials';
import { DrizzleAdapter } from '@auth/drizzle-adapter';
import { db } from '@/lib/db';
import bcrypt from 'bcryptjs';
import { eq } from 'drizzle-orm';
import { users, accounts, sessions, verificationTokens } from '@/lib/db/schema';
import type { Adapter } from 'next-auth/adapters';

const authSecret = process.env.AUTH_SECRET || process.env.NEXTAUTH_SECRET;
if (!authSecret && process.env.NODE_ENV === 'production') {
  console.warn('[Auth] AUTH_SECRET is not set. Set AUTH_SECRET in production environment variables.');
}

/**
 * NextAuth configuration.
 * Note: NextAuth v5 Credentials provider requires JWT session strategy;
 * DrizzleAdapter tables remain wired for account/user persistence and optional OAuth.
 */
export const { handlers, auth, signIn, signOut } = NextAuth({
  adapter: DrizzleAdapter(db, {
    usersTable: users,
    accountsTable: accounts,
    sessionsTable: sessions,
    verificationTokensTable: verificationTokens,
  }) as Adapter,
  secret: authSecret,
  session: { strategy: 'jwt' },
  providers: [
    Credentials({
      name: 'credentials',
      credentials: {
        email: { label: 'Email', type: 'email' },
        password: { label: 'Password', type: 'password' },
      },
      async authorize(credentials) {
        if (!credentials?.email || !credentials?.password) return null;
        const email = String(credentials.email).trim().toLowerCase();
        const password = String(credentials.password);

        const user = await db.query.users.findFirst({
          where: eq(users.email, email),
        });

        if (!user?.passwordHash) return null;

        const isValid = await bcrypt.compare(password, user.passwordHash);
        if (!isValid) return null;

        return {
          id: user.id,
          name: user.name,
          email: user.email,
          image: user.image,
          username: user.username ?? undefined,
        };
      },
    }),
  ],
  pages: {
    signIn: '/login',
  },
  callbacks: {
    async jwt({ token, user }) {
      if (user) {
        token.id = user.id;
        token.username = (user as { username?: string | null }).username ?? undefined;
      }
      return token;
    },
    async session({ session, token }) {
      if (session.user && token) {
        if (typeof token.id === 'string') {
          session.user.id = token.id;
        }
        if (typeof token.username === 'string') {
          (session.user as { username?: string }).username = token.username;
        }
      }
      return session;
    },
  },
});
