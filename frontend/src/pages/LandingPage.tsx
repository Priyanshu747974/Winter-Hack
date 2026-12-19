import {
  ArrowRight,
  CloudFog,
  Map as MapIcon,
  Mic,
  Mountain,
  Radar,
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

  const capabilities = [
    {
      icon: CloudFog,
      title: 'Fog & Visibility',
      desc: 'Tracks visibility bands across every kilometer of your shift and planned road route.',
    },
    {
      icon: ThermometerSnowflake,
      title: 'Riding Wind Chill',
      desc: 'Calculates perceived cold factoring in your actual riding speed and wind.',
    },
    {
      icon: Snowflake,
      title: 'Black Ice & Wet Roads',
      desc: 'Flags near-freezing temperatures paired with rain, humidity, and steep slopes.',
    },
    {
      icon: Mountain,
      title: 'Hill & Mountain Mode',
      desc: 'Highlights elevation, grade, and snowfall risks on mountain and ghat corridors.',
    },
    {
      icon: Wind,
      title: 'Air Quality (PM2.5)',
      desc: 'Monitors hazardous nighttime PM2.5 exposure across Indian cities and highways.',
    },
    {
      icon: MapIcon,
      title: 'Safer Route Ranking',
      desc: 'Compares real road routes across India by hazard exposure and active closures.',
    },
    {
      icon: Mic,
      title: 'Hindi & English Voice',
      desc: 'Spoken hazard warnings and voice-assisted hazard reports for hands-light riding.',
    },
    {
      icon: Radar,
      title: 'On-Device Detection',
      desc: 'Live camera or image detection runs locally in your browser — no video leaves your device.',
    },
    {
      icon: Users,
      title: 'Check-ins & Contacts',
      desc: 'Scheduled safety check-ins, inactivity monitoring, and trusted-contact alerts.',
    },
  ];

  return (
    <div className="min-h-screen bg-[#F4F3EF] text-[#171918]">
      {/* Header */}
      <header className="mx-auto flex max-w-6xl items-center justify-between px-5 py-5">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#0E5A4E] text-white">
            <Shield className="h-4 w-4" aria-hidden="true" />
          </div>
          <div>
            <p className="text-sm font-bold tracking-tight text-[#171918]">Night Rider</p>
            <p className="text-[11px] text-[#5A5E5B]">Rider Safety Co-Pilot</p>
          </div>
        </div>
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => setLanguage(language === 'en' ? 'hi' : 'en')}
            className="min-h-[36px] rounded-lg border border-[#D6D3C9] bg-white px-3 text-xs font-medium text-[#171918] hover:bg-[#ECEAE3] cursor-pointer"
          >
            {language === 'en' ? 'हिन्दी' : 'English'}
          </button>
          <Link
            to={rider ? '/dashboard' : '/onboarding'}
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-[#0E5A4E] px-4 text-xs font-semibold text-white hover:bg-[#0A463D]"
          >
            {rider ? 'Open App' : 'Get Started'}
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </Link>
        </div>
      </header>

      {/* Hero */}
      <main className="mx-auto max-w-6xl px-5 pb-16 pt-10 lg:pt-16">
        <div className="grid items-start gap-12 lg:grid-cols-12">
          <div className="lg:col-span-7">
            <p className="text-xs font-semibold uppercase tracking-[0.08em] text-[#0E5A4E]">
              Built for night delivery riders across India
            </p>
            <h1 className="mt-4 text-4xl font-extrabold leading-[1.08] tracking-[-0.03em] text-[#171918] sm:text-5xl lg:text-[56px]">
              Know the road risk before you ride out.
            </h1>
            <p className="mt-5 max-w-xl text-base leading-relaxed text-[#4B504D]">
              {language === 'hi'
                ? 'भारत भर में रात के डिलीवरी राइडर्स के लिए सुरक्षा सहायक। किसी भी शहर में कोहरा, सर्द हवा, काली बर्फ, बर्फबारी और प्रदूषण के जोखिम देखें, सुरक्षित रूट चुनें और चेक-इन अलर्ट से जुड़े रहें।'
                : 'Search any city or road in India to check live fog, wind chill, ice, snow, and air quality risk. Compare safer routes, hear Hindi/English warnings, run on-device obstacle detection, and stay connected with trusted contacts.'}
            </p>
            <div className="mt-8 flex flex-wrap items-center gap-3">
              <Link
                to={rider ? '/dashboard' : '/onboarding'}
                className="inline-flex min-h-[46px] items-center gap-2 rounded-lg bg-[#0E5A4E] px-6 text-sm font-semibold text-white hover:bg-[#0A463D]"
              >
                {language === 'hi' ? 'शुरू करें' : rider ? 'Open Dashboard' : 'Create Rider Profile'}
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
              <Link
                to="/routes"
                className="inline-flex min-h-[46px] items-center gap-2 rounded-lg border border-[#CFCBC0] bg-white px-5 text-sm font-medium text-[#171918] hover:bg-[#ECEAE3]"
              >
                <MapIcon className="h-4 w-4 text-[#0E5A4E]" aria-hidden="true" />
                Plan a Route
              </Link>
            </div>
          </div>

          <div className="lg:col-span-5">
            <div className="rounded-xl border border-[#DDDAD0] bg-white p-6">
              <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.06em] text-[#5A5E5B]">
                <ShieldCheck className="h-4 w-4 text-[#0E5A4E]" />
                Risk Scoring Scale
              </div>
              <div className="mt-4 rounded-lg border border-[#E5E2D9] bg-[#F4F3EF] px-4 py-3 font-mono text-xs text-[#171918]">
                Ride Risk = max(fog, chill, ice, snow, air)
              </div>
              <p className="mt-3 text-xs leading-relaxed text-[#5A5E5B]">
                Every reading is computed live from real forecasts and active rider reports on a 0–100 scale:
              </p>
              <div className="mt-4 divide-y divide-[#ECEAE3] border-y border-[#ECEAE3] text-sm">
                <div className="flex items-center justify-between py-2.5">
                  <span className="flex items-center gap-2 font-medium text-[#14653A]">
                    <span className="h-2.5 w-2.5 rounded-full bg-[#16A34A]" /> Low Risk
                  </span>
                  <span className="font-mono text-xs text-[#5A5E5B]">0 – 34</span>
                </div>
                <div className="flex items-center justify-between py-2.5">
                  <span className="flex items-center gap-2 font-medium text-[#925400]">
                    <span className="h-2.5 w-2.5 rounded-full bg-[#D97706]" /> Moderate Risk
                  </span>
                  <span className="font-mono text-xs text-[#5A5E5B]">35 – 69</span>
                </div>
                <div className="flex items-center justify-between py-2.5">
                  <span className="flex items-center gap-2 font-medium text-[#A61B11]">
                    <span className="h-2.5 w-2.5 rounded-full bg-[#DC2626]" /> High Risk
                  </span>
                  <span className="font-mono text-xs text-[#5A5E5B]">70 – 100</span>
                </div>
              </div>
              <p className="mt-4 text-[11px] text-[#5A5E5B]">
                Works anywhere in India via live place search or device GPS.
              </p>
            </div>
          </div>
        </div>

        {/* Capabilities */}
        <section className="mt-16 border-t border-[#DDDAD0] pt-12" aria-labelledby="capabilities-heading">
          <div className="max-w-xl">
            <h2 id="capabilities-heading" className="text-2xl font-bold tracking-[-0.02em] text-[#171918]">
              Practical tools for night shifts
            </h2>
            <p className="mt-1.5 text-sm text-[#5A5E5B]">
              Focused features that work together before and during your ride.
            </p>
          </div>
          <div className="mt-8 grid gap-px overflow-hidden rounded-xl border border-[#DDDAD0] bg-[#DDDAD0] sm:grid-cols-2 lg:grid-cols-3">
            {capabilities.map((f) => {
              const Icon = f.icon;
              return (
                <div key={f.title} className="bg-white p-5">
                  <Icon className="h-5 w-5 text-[#0E5A4E]" aria-hidden="true" />
                  <h3 className="mt-3 text-sm font-semibold text-[#171918]">{f.title}</h3>
                  <p className="mt-1 text-xs leading-relaxed text-[#5A5E5B]">{f.desc}</p>
                </div>
              );
            })}
          </div>
        </section>

        <div className="mt-10 rounded-lg border border-[#F3CE85] bg-[#FEF3DD] px-4 py-3 text-xs text-[#704000]">
          {EMERGENCY_DISCLAIMER[language]}
        </div>
      </main>
    </div>
  );
}
