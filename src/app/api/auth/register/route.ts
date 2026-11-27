import { NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { users } from '@/lib/db/schema';
import { workspaces, workspaceMembers } from '@/lib/db/schema/workspaces';
import { projects } from '@/lib/db/schema/projects';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { eq, or } from 'drizzle-orm';
import crypto from 'crypto';

const registerSchema = z.object({
  name: z.string().trim().min(1).max(100),
  username: z
    .string()
    .trim()
    .toLowerCase()
    .min(3)
    .max(30)
    .regex(/^[a-z0-9_.-]+$/, 'Username can only contain letters, numbers, underscores, dots, and hyphens'),
  email: z.string().trim().toLowerCase().email(),
  password: z
    .string()
    .min(8)
    .max(128)
    .regex(/[A-Z]/, 'Must contain at least one uppercase letter')
    .regex(/[a-z]/, 'Must contain at least one lowercase letter')
    .regex(/[0-9]/, 'Must contain at least one number')
    .regex(/[^A-Za-z0-9]/, 'Must contain at least one special character'),
});

/**
 * User registration endpoint.
 * Creates user + default workspace + default project atomically inside a DB transaction.
 */
export async function POST(request: Request) {
  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json(
      { success: false, error: { code: 'INVALID_JSON', message: 'Invalid JSON request body' } },
      { status: 400 },
    );
  }

  try {
    const { name, username, email, password } = registerSchema.parse(rawBody);

    const existing = await db.query.users.findFirst({
      where: or(eq(users.email, email), eq(users.username, username)),
    });
    if (existing) {
      const field = existing.email === email ? 'Email' : 'Username';
      return NextResponse.json(
        { success: false, error: { code: 'CONFLICT', message: `${field} already taken` } },
        { status: 409 },
      );
    }

    const passwordHash = await bcrypt.hash(password, 12);
    const baseSlug = username.replace(/[^a-z0-9-]/g, '-').replace(/(^-|-$)+/g, '') || 'workspace';
    const uniqueSlug = `${baseSlug}-${crypto.randomBytes(3).toString('hex')}`;

    const user = await db.transaction(async (tx) => {
      const [insertedUser] = await tx
        .insert(users)
        .values({ name, username, email, passwordHash })
        .returning();

      const [workspace] = await tx
        .insert(workspaces)
        .values({
          name: `${name}'s Workspace`,
          slug: uniqueSlug,
        })
        .returning();

      await tx.insert(workspaceMembers).values({
        workspaceId: workspace.id,
        userId: insertedUser.id,
        role: 'owner',
      });

      await tx.insert(projects).values({
        workspaceId: workspace.id,
        name: 'General',
        description: 'Default project for conversations',
      });

      return insertedUser;
    });

    return NextResponse.json(
      { success: true, data: { id: user.id, name: user.name, username: user.username, email: user.email } },
      { status: 201 },
    );
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        { success: false, error: { code: 'VALIDATION_ERROR', message: 'Invalid input', details: error.errors } },
        { status: 400 },
      );
    }
    console.error('Registration error:', error);
    return NextResponse.json(
      { success: false, error: { code: 'INTERNAL_ERROR', message: 'Registration failed' } },
      { status: 500 },
    );
  }
}
