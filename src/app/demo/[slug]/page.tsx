import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import { sql } from '@/lib/db';
import { getUser } from '@/lib/auth';
import { getSettings } from '@/lib/settings';
import type { DemoConfig } from '@/lib/agents/demo';
import { DemoBeacon } from '@/components/demo-beacon';

export const dynamic = 'force-dynamic';

async function load(slug: string) {
  const [d] = await sql`select d.slug, d.config, d.status, d.html, d.url, c.name from demos d join companies c on c.id = d.company_id where d.slug = ${slug}`;
  return d && d.status === 'live' ? { ...(d.config as DemoConfig), html: d.html as string | null, url: d.url as string | null, name: d.name as string } : null;
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const c = await load((await params).slug);
  return { title: c ? `${c.name}, website demo` : 'Demo', robots: { index: false, follow: false } };
}

const wa = (n?: string) => (n ? `https://wa.me/${n.replace(/[^\d]/g, '')}` : undefined);

export default async function DemoPage({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ preview?: string }> }) {
  const { slug } = await params;
  const c = await load(slug);
  if (!c) notFound();
  const s = await getSettings();
  const staff = (await searchParams).preview === '1' && !!(await getUser());
  // A site built somewhere else: count the visit, then go there.
  if (c.url) return <main className="grid min-h-dvh place-items-center bg-white p-6 text-center text-[#111]"><DemoBeacon slug={slug} skip={staff} go={c.url} /><p>Opening the website for {c.name}. <a href={c.url} className="font-semibold underline">Open it now</a></p></main>;
  const rtl = c.dir === 'rtl';
  const P = c.theme.primary, A = c.theme.accent;
  const call = c.contact.phone ? `tel:${c.contact.phone}` : undefined;
  const w = wa(c.contact.whatsapp);
  const ig = c.contact.instagram ? `https://instagram.com/${c.contact.instagram}` : undefined;

  const ribbon = (
    <div dir="ltr" className="flex shrink-0 items-center justify-center bg-[#0b0b0c] px-4 py-2 text-center text-xs text-white/80">
      <span>Free sample website built for {c.brand.name} by <a href={s.brand.website} className="font-semibold text-white underline underline-offset-2">{s.brand.name}</a></span>
    </div>
  );
  // A page of its own. The sandbox keeps its scripts away from this site's cookies.
  if (c.html) return (
    <div className="flex h-dvh flex-col bg-white">
      <DemoBeacon slug={slug} skip={staff} />
      {ribbon}
      <iframe title={c.brand.name} srcDoc={c.html} className="w-full flex-1 border-0" sandbox="allow-scripts allow-popups allow-popups-to-escape-sandbox allow-forms allow-top-navigation-by-user-activation" />
    </div>
  );

  return (
    <div dir={c.dir} lang={rtl ? 'ar' : 'en'} className="min-h-screen bg-[#fafaf9] text-[#111] antialiased" style={{ ['--p' as string]: P, ['--a' as string]: A }}>
      <DemoBeacon slug={slug} skip={staff} />
      {ribbon}

      <header className="sticky top-0 z-20 border-b border-black/5 bg-white/85 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-5 py-4">
          <div className="text-lg font-extrabold tracking-tight" style={{ color: P }}>{c.brand.name}</div>
          <nav className="hidden gap-7 text-sm font-medium text-black/60 sm:flex">
            <a href="#services" className="hover:text-black">{rtl ? 'الخدمات' : 'Services'}</a>
            <a href="#about" className="hover:text-black">{c.about.title}</a>
            <a href="#contact" className="hover:text-black">{rtl ? 'تواصل' : 'Contact'}</a>
          </nav>
          {(w || call) && <a href={w ?? call} className="rounded-full px-4 py-2 text-sm font-semibold text-white" style={{ background: P }}>{c.hero.cta}</a>}
        </div>
      </header>

      <section className="relative overflow-hidden">
        <div className="absolute inset-0 opacity-[0.12]" style={{ background: `radial-gradient(60% 80% at 80% 0%, ${A}, transparent 70%), radial-gradient(50% 60% at 0% 100%, ${P}, transparent 70%)` }} />
        <div className="relative mx-auto max-w-6xl px-5 py-20 sm:py-28">
          <div className="mb-4 text-xs font-bold uppercase tracking-[0.25em]" style={{ color: P }}>{c.brand.tagline}</div>
          <h1 className="max-w-3xl text-4xl font-black leading-[1.1] tracking-tight sm:text-6xl">{c.hero.headline}</h1>
          <p className="mt-6 max-w-xl text-lg leading-relaxed text-black/60">{c.hero.sub}</p>
          <div className="mt-9 flex flex-wrap gap-3">
            {(w || call) && <a href={w ?? call} className="rounded-full px-6 py-3.5 text-sm font-semibold text-white shadow-lg" style={{ background: P }}>{c.hero.cta}</a>}
            <a href="#services" className="rounded-full border border-black/10 bg-white px-6 py-3.5 text-sm font-semibold">{rtl ? 'شوف الخدمات' : 'See services'}</a>
          </div>
        </div>
      </section>

      <section id="services" className="mx-auto max-w-6xl px-5 py-16">
        <h2 className="text-3xl font-black tracking-tight">{rtl ? 'الخدمات' : 'Services'}</h2>
        <div className="mt-8 grid gap-4 sm:grid-cols-3">
          {c.services.map((sv, i) => (
            <div key={i} className="rounded-3xl border border-black/5 bg-white p-6 shadow-sm">
              <div className="mb-4 flex h-10 w-10 items-center justify-center rounded-2xl text-sm font-black text-white" style={{ background: P }}>{String(i + 1).padStart(2, '0')}</div>
              <h3 className="text-lg font-bold">{sv.title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-black/60">{sv.desc}</p>
            </div>
          ))}
        </div>
      </section>

      <section id="about" className="border-y border-black/5 bg-white">
        <div className="mx-auto grid max-w-6xl gap-10 px-5 py-16 sm:grid-cols-2">
          <div>
            <h2 className="text-3xl font-black tracking-tight">{c.about.title}</h2>
            <p className="mt-4 text-base leading-relaxed text-black/65">{c.about.body}</p>
          </div>
          <ul className="space-y-4">
            {c.why.map((x, i) => (
              <li key={i} className="flex gap-4 rounded-2xl p-4" style={{ background: `${A}22` }}>
                <span className="mt-0.5 h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: P }} />
                <div><div className="font-bold">{x.title}</div><div className="mt-0.5 text-sm text-black/60">{x.desc}</div></div>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <section id="contact" className="mx-auto max-w-6xl px-5 py-16">
        <div className="rounded-[2rem] p-8 text-white sm:p-12" style={{ background: `linear-gradient(135deg, ${P}, ${P}dd)` }}>
          <h2 className="text-3xl font-black tracking-tight">{rtl ? 'تواصل معانا' : 'Get in touch'}</h2>
          <div className="mt-6 grid gap-3 text-sm sm:grid-cols-2">
            {c.contact.phone && <a href={call} className="rounded-2xl bg-white/15 px-5 py-4 font-semibold backdrop-blur hover:bg-white/25">📞 <span dir="ltr">{c.contact.phone}</span></a>}
            {w && <a href={w} className="rounded-2xl bg-white/15 px-5 py-4 font-semibold backdrop-blur hover:bg-white/25">💬 WhatsApp</a>}
            {ig && <a href={ig} className="rounded-2xl bg-white/15 px-5 py-4 font-semibold backdrop-blur hover:bg-white/25">📷 @{c.contact.instagram}</a>}
            {(c.contact.address || c.contact.city) && <div className="rounded-2xl bg-white/15 px-5 py-4 font-semibold backdrop-blur">📍 {c.contact.address ?? c.contact.city}</div>}
          </div>
        </div>
      </section>

      <footer className="border-t border-black/5 py-8 text-center text-xs text-black/40">© {c.brand.name}</footer>

      {/* pitch bar */}
      <div dir="ltr" className="sticky bottom-0 z-30 border-t border-white/10 bg-[#0b0b0c]/95 px-4 py-3 backdrop-blur">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3">
          <div className="text-sm text-white/80"><span className="font-bold text-white">Like it?</span> I&apos;ll launch this under your own name &amp; domain.</div>
          <div className="flex gap-2">
            {s.brand.bookingUrl && <a href={s.brand.bookingUrl} className="rounded-xl bg-blue-600 px-4 py-2 text-xs font-semibold text-white">Book 20 min</a>}
            <a href={`https://wa.me/${s.brand.whatsapp.replace(/[^\d]/g, '')}?text=${encodeURIComponent(`Hi Seif, I saw the demo for ${c.brand.name}`)}`} className="rounded-xl border border-white/15 bg-white/5 px-4 py-2 text-xs font-semibold text-white">WhatsApp {s.brand.name.split(' ')[0]}</a>
          </div>
        </div>
      </div>
    </div>
  );
}
