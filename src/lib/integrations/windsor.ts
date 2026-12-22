import { jfetch } from './http';
import { callTool } from './mcp';
import { access, SERVICES, signinToken } from './signin';

type Row = Record<string, unknown>;
const tool = async <T>(name: string, args: Row = {}) => callTool<T>(SERVICES.windsor.mcp, await signinToken('windsor'), name, args, 90_000);

/** Numbers of the accounts you connected in Windsor.ai. */
export async function fetchConnector(connector: string, fields: string, preset = 'last_7d'): Promise<Row[]> {
  const a = await access('windsor');
  if (a.token) return (await tool<{ data?: Row[] }>('get_data', { connector, fields: fields.split(','), date_preset: preset })).data ?? [];
  return (await jfetch<{ data?: Row[] }>(`https://connectors.windsor.ai/${connector}?api_key=${a.key}&date_preset=${preset}&fields=${encodeURIComponent(fields)}`, { timeoutMs: 40000 })).data ?? [];
}

type Connected = { id: string; accounts: { id: string; name: string }[] };
export const connectors = async () => (await tool<{ result?: Connected[] }>('get_connectors', { include_actions: false, include_options: false })).result ?? [];

/** Publishes on your Instagram or Facebook page through Windsor.ai, so no Meta app is needed. Null when that account is not connected there. */
export async function publish(pl: 'instagram' | 'facebook', caption: string, media: string | undefined, kind: 'image' | 'reel' | 'story'): Promise<{ id: string } | null> {
  const connector = pl === 'instagram' ? 'instagram' : 'facebook_organic';
  const account = (await connectors()).find((c) => c.id === connector)?.accounts[0]?.id;
  if (!account || (pl === 'instagram' && !media)) return null;
  const [action, params] = pl === 'instagram'
    ? kind === 'reel' ? ['create_video_post', { video_url: media, caption }] : kind === 'story' ? ['create_story', { image_url: media }] : ['create_image_post', { image_url: media, caption }]
    : !media ? ['create_post', { message: caption }] : kind === 'reel' ? ['create_reel', { video_url: media, description: caption }] : ['create_photo_post', { image_url: media, caption }];
  const r = await tool<Row>('execute_action', { connector, account, action, params });
  const inner = (typeof r.result === 'object' && r.result ? r.result : r) as Row;
  return { id: String(inner.id ?? inner.media_id ?? inner.post_id ?? 'windsor') };
}
