import type { NextRequest } from 'next/server';
import { endSignIn } from '../../../../lib/signInRoute.ts';

export const GET = (request: NextRequest) => endSignIn('thaid', request.nextUrl.searchParams);
