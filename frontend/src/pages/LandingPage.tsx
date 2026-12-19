import {
  ArrowRight,
  BellRing,
  CloudFog,
  Map as MapIcon,
  Mic,
  Mountain,
  Shield,
  ShieldCheck,
  Snowflake,
  ThermometerSnowflake,
  Users,
  Wind,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { EMERGENCY_DISCLAIMER } from '../constants/hazards';
import { useRider } from '../context/RiderContext';

export function LandingPage() {
  const { language, setLanguage, rider } = useRider();

  const features = [
    {
      icon: CloudFog,
      title: 'Fog Risk Detection',
      desc: 'Tracks visibility bands (IMD categories) along your shift and every ~1 km route segment.',
    },
    {
      icon: ThermometerSnowflake,
      title: 'Riding Chill Monitoring',
      desc: 'Computes wind chill factoring in your riding speed against freezing winter air.',
    },
    {
      icon: Snowflake,
      title: 'Black Ice Risk',
      desc: 'Combines near-freezing temps, recent rain, humidity, and hill slopes.',
    },
    {
      icon: Mountain,
      title: 'Snow & Hill Mode',
      desc: 'Auto-enables hill mode above 1,000 m or steep grades, highlighting mountain hazards.',
    },
    {
      icon: Wind,
      title: 'Air Pollution (PM2.5)',
      desc: 'Surfaces hazardous night-time PM2.5 levels across North India plains and hills.',
    },
    {
      icon: MapIcon,
      title: 'Safer Route Ranking',
      desc: 'Compares real OSRM road alternatives by risk exposure and closures, not just speed.',
    },
    {
      icon: Mic,
      title: 'Hindi Voice Warnings',
      desc: 'Spoken alerts and voice hazard parsing via Amazon Polly (with offline MOCK mode & browser fallback).',
    },
    {
      icon: ShieldCheck,
      title: 'Safety Check-ins',
      desc: 'Periodic "Are you safe?" confirmations and inactivity monitoring during consented sessions.',
    },
    {
      icon: Users,
      title: 'Trusted-Contact Alerts',
      desc: 'Explicit consent-based alerts via Amazon SNS when check-ins are missed or SOS is raised.',
    },
  ];

  return (
    <div className="min-h-screen bg-[#07111f] text-slate-100">
      {/* Header */}
      <header className="mx-auto flex max-w-6xl items-center justify-between px-4 py-5 sm:px-6">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-cyan-500/35 bg-cyan-500/10 text-cyan-400">
            <Shield className="h-5 w-5" aria-hidden="true" />
          </div>
          <div>
            <p className="text-base font-bold tracking-wider text-white">NIGHT RIDER</p>
            <p className="text-[11px] text-slate-400">Winter Safety Co-Pilot</p>
          </div>
        </div>
        <div className="flex items-center gap-2 sm:gap-3">
          <button
            type="button"
            onClick={() => setLanguage(language === 'en' ? 'hi' : 'en')}
            className="min-h-[38px] rounded-xl border border-slate-700 bg-slate-800/70 px-3 text-xs font-semibold text-slate-200 hover:bg-slate-700 cursor-pointer"
          >
            {language === 'en' ? 'हिन्दी' : 'English'}
          </button>
          <Link
            to={rider ? '/dashboard' : '/onboarding'}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-cyan-500 px-4 text-xs font-semibold text-slate-950 hover:bg-cyan-400"
          >
            {rider ? 'Open Dashboard' : 'Get Started'}
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </Link>
        </div>
      </header>

      {/* Hero */}
      <main className="mx-auto max-w-6xl px-4 pb-16 pt-8 sm:px-6 sm:pt-14">
        <div className="grid items-center gap-10 lg:grid-cols-12">
          <div className="lg:col-span-7">
            <div className="inline-flex items-center gap-2 rounded-full border border-cyan-500/30 bg-cyan-500/10 px-3.5 py-1 text-xs font-medium text-cyan-300">
              <BellRing className="h-3.5 w-3.5" aria-hidden="true" />
              North India Night Delivery • Plains &amp; Hills
            </div>
            <h1 className="mt-5 text-4xl font-extrabold tracking-tight text-white sm:text-5xl lg:text-6xl">
              Ride Smarter.
              <br />
              <span className="bg-gradient-to-r from-cyan-400 to-sky-300 bg-clip-text text-transparent">
                Stay Safer.
              </span>
            </h1>
            <p className="mt-5 max-w-2xl text-base leading-relaxed text-slate-300 sm:text-lg">
              {language === 'hi'
                ? 'उत्तर भारत में रात के डिलीवरी राइडर्स के लिए विंटर सेफ्टी को-पायलट। कोहरा, सर्द हवा, काली बर्फ, बर्फबारी और प्रदूषण के जोखिम जानें, सुरक्षित रूट चुनें और चेक-इन अलर्ट से जुड़े रहें।'
                : 'A winter safety co-pilot built for night delivery riders across North India. Monitor fog, riding chill, black ice, snow, and air pollution, compare real road routes by risk, receive Hindi voice warnings, and stay connected with trusted contacts.'}
            </p>
            <div className="mt-8 flex flex-wrap items-center gap-3">
              <Link
                to={rider ? '/dashboard' : '/onboarding'}
                className="inline-flex min-h-[50px] items-center gap-2 rounded-xl bg-cyan-500 px-6 py-3 text-sm font-bold text-slate-950 shadow-lg shadow-cyan-500/20 hover:bg-cyan-400"
              >
                {language === 'hi' ? 'शुरू करें' : 'Get Started'}
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
              <Link
                to="/routes"
                className="inline-flex min-h-[50px] items-center gap-2 rounded-xl border border-slate-700 bg-slate-800/70 px-6 py-3 text-sm font-semibold text-slate-100 hover:bg-slate-700/80"
              >
                <MapIcon className="h-4 w-4 text-cyan-400" aria-hidden="true" />
                Explore Route Planner
              </Link>
            </div>
            <p className="mt-6 text-xs text-slate-400">
              Live data comes directly from the Night Rider v0.3 FastAPI backend. No fabricated risk readings are
              shown here.
            </p>
          </div>

          <div className="lg:col-span-5">
            <div className="rounded-3xl border border-slate-800 bg-[#0b192c]/90 p-6 shadow-2xl shadow-black/40">
              <p className="text-xs font-semibold uppercase tracking-wider text-cyan-400">
                How Night Rider scores risk
              </p>
              <div className="mt-4 rounded-2xl border border-slate-800 bg-[#07111f] p-4 font-mono text-sm text-cyan-200">
                Ride Risk = max(fog, chill, ice, snow, air)
              </div>
              <p className="mt-3 text-xs text-slate-400">
                All calculations run on the backend using live forecasts and active rider reports. Scores are
                first-version guidance estimates (0–100):
              </p>
              <div className="mt-4 space-y-2.5">
                <div className="flex items-center justify-between rounded-xl border border-emerald-500/25 bg-emerald-500/10 px-4 py-2.5 text-sm">
                  <span className="font-semibold text-emerald-300">Low Risk (Green)</span>
                  <span className="tabular-nums text-emerald-200">0 – 34</span>
                </div>
                <div className="flex items-center justify-between rounded-xl border border-amber-500/25 bg-amber-500/10 px-4 py-2.5 text-sm">
                  <span className="font-semibold text-amber-300">Moderate Risk (Amber)</span>
                  <span className="tabular-nums text-amber-200">35 – 69</span>
                </div>
                <div className="flex items-center justify-between rounded-xl border border-red-500/25 bg-red-500/10 px-4 py-2.5 text-sm">
                  <span className="font-semibold text-red-300">High Risk (Red)</span>
                  <span className="tabular-nums text-red-200">70 – 100</span>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Capabilities Grid */}
        <section className="mt-16" aria-labelledby="capabilities-heading">
          <h2 id="capabilities-heading" className="text-2xl font-bold tracking-tight text-white">
            Built for real winter riding conditions
          </h2>
          <p className="mt-2 text-sm text-slate-400">
            Every feature connects to the Night Rider v0.3 backend APIs.
          </p>
          <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {features.map((f) => {
              const Icon = f.icon;
              return (
                <div
                  key={f.title}
                  className="rounded-2xl border border-slate-800/80 bg-[#0c1c31]/80 p-5 transition hover:border-cyan-500/35"
                >
                  <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-xl bg-cyan-500/10 text-cyan-400">
                    <Icon className="h-5 w-5" aria-hidden="true" />
                  </div>
                  <h3 className="text-sm font-semibold text-white">{f.title}</h3>
                  <p className="mt-1.5 text-xs leading-relaxed text-slate-400">{f.desc}</p>
                </div>
              );
            })}
          </div>
        </section>

        {/* Disclaimer */}
        <div className="mt-12 rounded-2xl border border-amber-500/25 bg-amber-950/20 p-4 text-xs text-amber-100/90">
          {EMERGENCY_DISCLAIMER[language]}
        </div>
      </main>
    </div>
  );
}
