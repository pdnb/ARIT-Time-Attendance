import { redirect } from 'next/navigation';
import { requireUser } from '../lib/session.ts';

export default async function Home() {
  redirect((await requireUser()).role === 'admin' ? '/today' : '/me');
}
