// The services that can be connected through their own sign-in page (signin.ts), instead of a pasted key.
export type Service = {
  name: string;
  /** The key this sign-in stands in for. */
  key: string;
  /** Where the service describes its sign-in. OpenRouter has its own simpler one. */
  about?: string;
  /** Only what the CRM uses. */
  scope?: string;
  /** Its MCP server, when the sign-in is accepted only there. */
  mcp?: string;
  /** What the token is for, when that is not the MCP address itself. */
  resource?: string;
  /** Reads the CRM's card (/oauth-client.json) instead of registering the CRM. */
  card?: true;
};
const about = (host: string) => `https://${host}/.well-known/oauth-authorization-server`;
export const SERVICES = {
  elevenlabs: { name: 'ElevenLabs', key: 'ELEVENLABS_API_KEY', about: about('api.us.elevenlabs.io'), scope: 'text_to_speech user_read', card: true },
  apify: { name: 'Apify', key: 'APIFY_TOKEN', about: about('mcp.apify.com'), scope: 'full_api_access' },
  apollo: { name: 'Apollo', key: 'APOLLO_API_KEY', about: about('mcp.apollo.io'), scope: 'read_user_profile app_scopes mcp_scope people_match mixed_people_api_search', mcp: 'https://mcp.apollo.io/mcp' },
  resend: { name: 'Resend', key: 'RESEND_API_KEY', about: about('api.resend.com'), scope: 'emails:send' },
  windsor: { name: 'Windsor.ai', key: 'WINDSOR_API_KEY', about: about('mcp.windsor.ai'), scope: 'create offline_access', mcp: 'https://mcp.windsor.ai/' },
  metricool: { name: 'Metricool', key: 'METRICOOL', about: about('ai.metricool.com'), scope: 'mcp:read mcp:write', mcp: 'https://ai.metricool.com/mcp' },
  supabase: { name: 'Supabase', key: 'SUPABASE_ACCESS_TOKEN', about: about('api.supabase.com'), scope: 'organizations:read projects:read' },
  openrouter: { name: 'OpenRouter', key: 'OPENROUTER_API_KEY' },
  hunter: { name: 'Hunter', key: 'HUNTER_API_KEY', about: about('hunter.io'), scope: 'read', mcp: 'https://mcp.hunter.io/mcp', resource: 'https://mcp.hunter.io' },
} satisfies Record<string, Service>;
export type ServiceId = keyof typeof SERVICES;
export const isService = (id: string): id is ServiceId => Object.hasOwn(SERVICES, id);
