import { redirect } from 'next/navigation';
import { auth } from '@/lib/auth';

export const dynamic = 'force-dynamic';

export default async function RootPage() {
  let session = null;
  try {
    session = await auth();
  } catch {
    session = null;
  }

  if (session?.user) {
    redirect('/dashboard');
  } else {
    redirect('/login');
  }
}
