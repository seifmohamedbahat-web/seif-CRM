import { sql } from '../db';
import { askJson } from '../llm';
import { getSettings } from '../settings';
import { logActivity, type Actor } from '../activity';
import { rand, slugify } from '../util';

export type DemoConfig = {
  lang: 'ar-eg' | 'ar-gulf' | 'en'; dir: 'rtl' | 'ltr';
  brand: { name: string; tagline: string };
  theme: { primary: string; accent: string; style: string };
  hero: { headline: string; sub: string; cta: string };
  about: { title: string; body: string };
  services: { title: string; desc: string }[];
  why: { title: string; desc: string }[];
  contact: { phone?: string; whatsapp?: string; instagram?: string; address?: string; city?: string; email?: string };
  cta: { label: string; url: string };
};

type Co = { id: string; name: string; industry: string | null; city: string | null; address: string | null; phone: string | null; whatsapp: string | null; instagram: string | null; language: 'ar-eg' | 'ar-gulf' | 'en'; rating: number | null; bio: string | null };

const STYLES: { key: string; match: RegExp; primary: string; accent: string }[] = [
  { key: 'clinic', match: /dent|clinic|doctor|medical|عيادة|طبيب|اسنان|أسنان|derm|skin|physio|health|hospital|lab/i, primary: '#0d9488', accent: '#5eead4' },
  { key: 'food', match: /restaurant|cafe|coffee|bakery|food|مطعم|كافيه|مخبز|burger|pizza|sweet|حلويات/i, primary: '#d97706', accent: '#fcd34d' },
  { key: 'beauty', match: /salon|beauty|barber|spa|nail|makeup|hair|صالون|تجميل|حلاق|lash/i, primary: '#db2777', accent: '#f9a8d4' },
  { key: 'design', match: /interior|design|architect|decor|furniture|ديكور|تصميم|معماري|construction|contracting|مقاولات/i, primary: '#2563eb', accent: '#93c5fd' },
  { key: 'fitness', match: /gym|fitness|crossfit|yoga|sport|جيم|رياضة|coach/i, primary: '#16a34a', accent: '#86efac' },
  { key: 'auto', match: /car|auto|garage|tire|mechanic|سيارات|ميكانيكا/i, primary: '#dc2626', accent: '#fca5a5' },
  { key: 'edu', match: /school|academy|course|training|tutor|center|مدرسة|أكاديمية|سنتر|تدريب/i, primary: '#7c3aed', accent: '#c4b5fd' },
];
const styleFor = (industry?: string | null, name?: string) => STYLES.find((s) => s.match.test(`${industry ?? ''} ${name ?? ''}`)) ?? { key: 'generic', primary: '#2563eb', accent: '#60a5fa' };

const SERVICES: Record<string, { en: [string, string][]; ar: [string, string][] }> = {
  clinic: { en: [['Consultation', 'A clear first visit: examination, diagnosis and a plan explained simply.'], ['Treatments', 'Modern treatments delivered with care and comfort.'], ['Follow-up care', 'Check-ins and guidance so results last.']], ar: [['الكشف والاستشارة', 'زيارة أولى واضحة: فحص وتشخيص وخطة علاج متشرحة ببساطة.'], ['العلاج', 'علاجات حديثة بعناية وراحة.'], ['المتابعة', 'متابعة وإرشادات عشان النتيجة تكمل.']] },
  food: { en: [['Our menu', 'Fresh dishes prepared daily.'], ['Dine in', 'A welcoming place to eat with friends and family.'], ['Order & delivery', 'Order by phone or WhatsApp.']], ar: [['المنيو', 'أكل طازة بيتحضّر كل يوم.'], ['القعدة عندنا', 'مكان مريح لقعدة مع الأصحاب والعيلة.'], ['الطلب والتوصيل', 'اطلب بالتليفون أو واتساب.']] },
  beauty: { en: [['Hair & styling', 'Cuts, colour and styling tailored to you.'], ['Skin & beauty care', 'Treatments for a fresh, natural look.'], ['Bookings', 'Book your slot in a message.']], ar: [['الشعر والستايل', 'قصّات وألوان وستايل على مزاجك.'], ['العناية بالبشرة والجمال', 'عناية لمظهر طبيعي ومنتعش.'], ['الحجز', 'احجز ميعادك برسالة.']] },
  design: { en: [['Concept & planning', 'We turn your needs into a clear plan.'], ['Design & visualisation', 'See the result before we build.'], ['Execution', 'Careful delivery from start to finish.']], ar: [['الفكرة والتخطيط', 'بنحوّل احتياجك لخطة واضحة.'], ['التصميم والتصور', 'شوف النتيجة قبل ما نبدأ التنفيذ.'], ['التنفيذ', 'تنفيذ بدقة من أول الشغل لآخره.']] },
  fitness: { en: [['Training plans', 'Programs built around your goals.'], ['Coaching', 'Guidance to train safely and consistently.'], ['Membership', 'Flexible ways to join.']], ar: [['برامج التمرين', 'برامج متفصلة على هدفك.'], ['التدريب', 'إرشاد عشان تتمرن صح وبانتظام.'], ['الاشتراك', 'طرق اشتراك مرنة.']] },
  generic: { en: [['What we do', 'Quality products and services for our customers.'], ['How we work', 'Simple, honest and reliable.'], ['Get in touch', 'Message us and we will reply quickly.']], ar: [['اللي بنقدمه', 'منتجات وخدمات بجودة لعملائنا.'], ['طريقة شغلنا', 'بسيطة وأمينة وبنلتزم بمواعيدنا.'], ['تواصل معانا', 'ابعتلنا وهنرد عليك بسرعة.']] },
};

function templateConfig(c: Co, brandWebsite: string): DemoConfig {
  const st = styleFor(c.industry, c.name);
  const ar = c.language !== 'en';
  const sv = SERVICES[st.key] ?? SERVICES.generic;
  const rows = (ar ? sv.ar : sv.en).map(([title, desc]) => ({ title, desc }));
  const place = c.city ?? '';
  return {
    lang: c.language, dir: ar ? 'rtl' : 'ltr',
    brand: { name: c.name, tagline: ar ? (place ? `${c.industry ?? 'خدمات'} في ${place}` : (c.industry ?? '')) : `${c.industry ?? 'Business'}${place ? ` in ${place}` : ''}` },
    theme: { primary: st.primary, accent: st.accent, style: st.key },
    hero: ar
      ? { headline: `${c.name} — أهلاً بيك`, sub: `${c.industry ?? 'خدماتنا'}${place ? ` في ${place}` : ''}. تواصل معانا بسهولة واحجز في دقيقة.`, cta: 'تواصل معانا' }
      : { headline: `Welcome to ${c.name}`, sub: `${c.industry ?? 'Our services'}${place ? ` in ${place}` : ''}. Get in touch and book in a minute.`, cta: 'Contact us' },
    about: ar
      ? { title: 'عنّا', body: `${c.name}${place ? ` في ${place}` : ''}. بنهتم بالتفاصيل وبنخلي تجربتك سهلة ومريحة.` }
      : { title: 'About us', body: `${c.name}${place ? ` in ${place}` : ''}. We care about the details and make the experience easy.` },
    services: rows,
    why: ar
      ? [{ title: 'سهولة التواصل', desc: 'واتساب أو تليفون في أي وقت.' }, { title: 'اهتمام بالتفاصيل', desc: 'كل عميل بنتعامل معاه باهتمام.' }, { title: 'التزام بالمواعيد', desc: 'وقتك مهم عندنا.' }]
      : [{ title: 'Easy to reach', desc: 'Phone or WhatsApp, any time.' }, { title: 'Attention to detail', desc: 'Every customer gets our care.' }, { title: 'On time', desc: 'Your time matters.' }],
    contact: { phone: c.phone ?? undefined, whatsapp: c.whatsapp ?? c.phone ?? undefined, instagram: c.instagram ?? undefined, address: c.address ?? undefined, city: c.city ?? undefined },
    cta: { label: ar ? 'عايز موقع زي ده لشركتك؟' : 'Want a real website like this?', url: brandWebsite },
  };
}

const SYSTEM = `You write copy for a DEMO website for a real local business, built by a web developer as a free sample to win the client.
Return JSON: {"tagline":string,"hero":{"headline":string,"sub":string,"cta":string},"about":{"title":string,"body":string},
"services":[{"title":string,"desc":string}] (3-5 items),"why":[{"title":string,"desc":string}] (exactly 3)}.
Hard rules: use ONLY facts given. Do NOT invent testimonials, reviews, prices, statistics, awards, years in business, team names, or certifications.
Services must be generic to the business category. Short, warm, concrete copy. Write in the requested language
(ar-eg = natural Egyptian Arabic, ar-gulf = Gulf Arabic, en = English). Max 22 words per description.`;

export async function buildConfig(c: Co): Promise<DemoConfig> {
  const s = await getSettings();
  const base = templateConfig(c, s.brand.website);
  const ai = await askJson<{ tagline?: string; hero?: DemoConfig['hero']; about?: DemoConfig['about']; services?: DemoConfig['services']; why?: DemoConfig['why'] }>(
    SYSTEM,
    JSON.stringify({ language: c.language, name: c.name, category: c.industry, city: c.city, address: c.address, rating: c.rating, instagram_bio: c.bio }),
    'smart',
  );
  if (!ai) return base;
  return {
    ...base,
    brand: { ...base.brand, tagline: ai.tagline || base.brand.tagline },
    hero: ai.hero?.headline ? ai.hero : base.hero,
    about: ai.about?.body ? ai.about : base.about,
    services: ai.services?.length ? ai.services.slice(0, 5) : base.services,
    why: ai.why?.length === 3 ? ai.why : base.why,
  };
}

export async function ensureDemo(companyId: string, actor: Actor, force = false): Promise<{ id: string; slug: string; created: boolean }> {
  const [exist] = await sql`select id, slug from demos where company_id = ${companyId} and status = 'live' order by created_at desc limit 1`;
  if (exist && !force) return { id: exist.id, slug: exist.slug, created: false };
  const [c] = await sql`select id, name, industry, city, address, phone, whatsapp, instagram, language, rating, bio from companies where id = ${companyId}`;
  if (!c) throw new Error('Lead not found');
  const config = await buildConfig(c as Co);
  const slug = `${slugify(c.name)}-${rand(4)}`;
  const [d] = await sql`insert into demos (company_id, slug, config) values (${companyId}, ${slug}, ${sql.json(config as never)}) returning id`;
  await sql`update companies set status = case when status in ('new','researched') then 'demo_ready' else status end, updated_at = now() where id = ${companyId}`;
  await logActivity(actor, `built demo /${slug}`, 'company', companyId, { demo: d.id });
  return { id: d.id, slug, created: true };
}
