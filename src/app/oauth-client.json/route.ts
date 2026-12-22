import { NextResponse } from 'next/server';
import { appUrl } from '@/lib/env';

export const dynamic = 'force-dynamic';
/** The CRM's card. Bland and ElevenLabs read it to know who asks for a sign-in and where to send the owner back. It holds nothing private. */
export const GET = () => NextResponse.json({
  client_id: `${appUrl()}/oauth-client.json`, client_name: 'Seifo CRM', client_uri: appUrl(), logo_uri: `${appUrl()}/icons/icon-192.png`,
  redirect_uris: [...new Set([`${appUrl()}/api/signin/callback`, 'http://localhost:3000/api/signin/callback'])],
  grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'], token_endpoint_auth_method: 'none',
});
