import { NextResponse } from 'next/server';
import { changes } from '@/lib/db';
export const dynamic = 'force-dynamic';
/** Only a number: how often something on a page turned out to be different. It asks the database nothing. */
export const GET = () => NextResponse.json({ n: changes() });
