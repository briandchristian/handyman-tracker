import { Link } from 'react-router-dom';

import PublicNav from './PublicNav';
import Seo from './Seo';

import {
  COMPANY_ADDRESS_LINE,
  COMPANY_NAME,
  COMPANY_PHONE_DISPLAY,
  COMPANY_PHONE_TEL,
} from '../constants/companyContact';
import BrandMark from './BrandMark';
import { buildLocalBusinessJsonLd } from '../seo/siteMetadata';



const SERVICE_LINES = [

  {

    id: 'church',

    path: '/services/church-security',

    title: 'Church security',

    summary:

      'Alarms, cameras, and door schedules for the sanctuary, offices, and classrooms.',

    icon: (

      <svg aria-hidden className="h-7 w-7" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>

        <path strokeLinecap="round" strokeLinejoin="round" d="M3 21h18M4.5 21V9.75L12 3l7.5 6.75V21" />

        <path strokeLinecap="round" strokeLinejoin="round" d="M9 21v-6h6v6" />

      </svg>

    ),

  },

  {

    id: 'burglar',

    path: '/services/burglar-alarms',

    title: 'Burglar alarms',

    summary:

      'Intrusion detection, smart sensors, and loud or silent alerts tailored to your property.',

    icon: (

      <svg aria-hidden className="h-7 w-7" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>

        <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v3.75m0-10.036A11.959 11.959 0 013.598 6 11.99 11.99 0 003 9.749c0 5.592 3.824 10.29 9 11.623 5.176-1.332 9-6.03 9-11.622 0-1.31-.21-2.571-.598-3.751h-.152c-3.196 0-6.1-1.248-8.25-3.285z" />

      </svg>

    ),

  },

  {

    id: 'fire',

    path: '/services/fire-alarms',

    title: 'Fire alarms',

    summary:

      'Code-aware fire detection and notification systems for commercial and residential sites.',

    icon: (

      <svg aria-hidden className="h-7 w-7" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>

        <path strokeLinecap="round" strokeLinejoin="round" d="M15.362 5.214A8.252 8.252 0 0112 21 8.25 8.25 0 016.038 7.048 8.287 8.287 0 009 9.6a8.983 8.983 0 013.361-6.867 8.21 8.21 0 003 2.48z" />

        <path strokeLinecap="round" strokeLinejoin="round" d="M12 18a3.75 3.75 0 00.495-7.467 5.99 5.99 0 00-1.925 3.546 5.974 5.974 0 01-2.133-1A3.75 3.75 0 0012 18z" />

      </svg>

    ),

  },

  {

    id: 'cctv',

    path: '/services/cctv',

    title: 'CCTV & monitoring',

    summary:

      'High-definition cameras, remote viewing, and professional monitoring when you need eyes on site.',

    icon: (

      <svg aria-hidden className="h-7 w-7" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>

        <path strokeLinecap="round" strokeLinejoin="round" d="M6.827 6.175A2.31 2.31 0 015.186 7.23c-.38.054-.757.112-1.134.175C2.999 7.58 2.25 8.507 2.25 9.574V18a2.25 2.25 0 002.25 2.25h15A2.25 2.25 0 0021.75 18V9.574c0-1.067-.75-1.994-1.802-2.169a47.865 47.865 0 00-1.134-.175 2.31 2.31 0 01-1.64-1.055l-.822-1.316a2.192 2.192 0 00-1.736-1.039 48.774 48.774 0 00-5.232 0 2.192 2.192 0 00-1.736 1.039l-.821 1.316z" />

        <path strokeLinecap="round" strokeLinejoin="round" d="M16.5 12.75a4.5 4.5 0 11-9 0 4.5 4.5 0 019 0zM18.75 10.5h.008v.008h-.008V10.5z" />

      </svg>

    ),

  },

  {

    id: 'access',

    path: '/services/access-control',

    title: 'Access control',

    summary:

      'Keycards, fobs, and controlled entry so the right people get in — and everyone else stays out.',

    icon: (

      <svg aria-hidden className="h-7 w-7" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>

        <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 5.25a3 3 0 013 3m3 0a6 6 0 01-7.029 5.912c-.563-.097-1.159.026-1.563.43L10.5 17.25H8.25v2.25H6v2.25H2.25v-2.818c0-.597.237-1.17.659-1.591l6.499-6.499c.404-.404.527-1 .43-1.563A6 6 0 1121.75 8.25z" />

      </svg>

    ),

  },

  {

    id: 'networking',

    path: '/services/networking',

    title: 'Networking',

    summary:

      'Cabling, switches, and Wi-Fi placed so cameras, alarms, and computers stay connected.',

    icon: (

      <svg aria-hidden className="h-7 w-7" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>

        <path strokeLinecap="round" strokeLinejoin="round" d="M8.288 15.038a5.25 5.25 0 017.424 0M5.106 11.856c3.807-3.808 9.98-3.808 13.788 0M1.924 8.674c5.565-5.565 14.587-5.565 20.152 0M12.53 18.22l-.53.53-.53-.53a.75.75 0 011.06 0z" />

      </svg>

    ),

  },

  {

    id: 'structured-wiring',

    path: '/services/structured-wiring',

    title: 'Structured wiring',

    summary:

      'Data, phone, and TV cables pulled to the rooms you use and labeled in one closet.',

    icon: (

      <svg aria-hidden className="h-7 w-7" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>

        <path strokeLinecap="round" strokeLinejoin="round" d="M3.75 6A2.25 2.25 0 016 3.75h12A2.25 2.25 0 0120.25 6v12A2.25 2.25 0 0118 20.25H6A2.25 2.25 0 013.75 18V6z" />

        <path strokeLinecap="round" strokeLinejoin="round" d="M8.25 9.75h2.25v4.5H8.25zM13.5 9.75h2.25v4.5H13.5z" />

      </svg>

    ),

  },

  {

    id: 'home-automation',

    path: '/services/home-automation',

    title: 'Home automation',

    summary:

      'Lights, locks, and the thermostat on one plan with the alarm.',

    icon: (

      <svg aria-hidden className="h-7 w-7" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>

        <path strokeLinecap="round" strokeLinejoin="round" d="M12 18v-5.25m0 0a6.01 6.01 0 001.5-.189m-1.5.189a6.01 6.01 0 01-1.5-.189m3.75 7.478a12.06 12.06 0 01-4.5 0m3.75 2.383a14.406 14.406 0 01-3 0M14.25 18v-.192c0-.983.658-1.823 1.508-2.316a7.5 7.5 0 10-7.517 0c.85.493 1.509 1.333 1.509 2.316V18" />

      </svg>

    ),

  },

];



const TRUST_ITEMS = [

  { label: 'Licensed contractor', detail: 'Tennessee alarm company ID 2622' },

  { label: 'Design through install', detail: 'One team for bid, install, and support' },

  { label: 'Homes & businesses', detail: 'Retail, offices, churches, and residences' },

];



/**

 * Public marketing landing at /.
 * Dark hero with service cards, trust signals, and repeated CTAs for phone and desktop.
 * The H1 names licensed alarm and security installation in Middle Tennessee.
 * Hero service names link to the matching service pages.
 * The page shows the Leoma street address, phone, and license.
 * Quote buttons say Custom Request and open /bid. The path stays /bid.
 * Build a Bid is its own entry and opens /build-a-bid.
 */

export default function MarketingHome() {

  return (

    <div data-testid="marketing-page" className="w-full min-h-screen bg-slate-50 text-slate-900">

      <Seo
        title="Christian Security Services | Middle Tennessee Alarms"
        description="Licensed alarm contractor in Leoma for burglar alarms, fire alarms, CCTV, access control, networking, wiring, and home automation across Middle Tennessee. ID 2622. Call (931) 279-7879."
        path="/"
        jsonLd={buildLocalBusinessJsonLd()}
      />

      <PublicNav />



      <section className="relative overflow-hidden bg-gradient-to-br from-slate-950 via-slate-900 to-emerald-950 text-white">

        <div

          aria-hidden

          className="pointer-events-none absolute inset-0 opacity-40"

          style={{

            backgroundImage:

              'radial-gradient(circle at 20% 20%, rgba(16,185,129,0.25), transparent 45%), radial-gradient(circle at 80% 0%, rgba(56,189,248,0.12), transparent 40%)',

          }}

        />

        <div

          aria-hidden

          className="pointer-events-none absolute inset-0 bg-[linear-gradient(rgba(255,255,255,0.03)_1px,transparent_1px),linear-gradient(90deg,rgba(255,255,255,0.03)_1px,transparent_1px)] bg-[size:48px_48px] [mask-image:radial-gradient(ellipse_at_center,black,transparent_75%)]"

        />



        <main className="relative px-4 py-10 md:px-8 md:py-20 max-w-6xl mx-auto">

          <div

            data-testid="marketing-hero"

            className="grid gap-10 md:grid-cols-2 md:items-center"

          >

            <div
              data-testid="marketing-hero-copy"
              className="text-left md:text-center md:flex md:flex-col md:items-center"
            >

              <p className="inline-flex items-center gap-2 rounded-full border border-emerald-400/30 bg-emerald-500/10 px-3 py-1 text-xs font-semibold uppercase tracking-wide text-emerald-200">

                Licensed alarm contracting · Tennessee

              </p>

              <h1 className="mt-4 text-3xl md:text-4xl font-bold leading-tight tracking-tight text-balance">

                Licensed alarm and security installation in Middle Tennessee

              </h1>

              <p className="mt-3 md:mt-5 text-lg md:text-xl text-slate-200 max-w-xl md:mx-auto">

                Licensed alarm contracting for homes, churches, offices, and shops.

              </p>

              <p className="mt-3 text-slate-300 leading-relaxed max-w-xl md:mx-auto">

                Burglar alarms, fire alarms, access control, CCTV, networking, structured wiring, and home automation.

                Tell us about your project and we will follow up with a professional bid.

              </p>



              <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:flex-wrap md:justify-center">

                <Link

                  to="/bid"

                  className="inline-flex justify-center items-center min-h-[48px] rounded-lg bg-emerald-500 px-6 py-3 font-semibold text-slate-950 shadow-lg shadow-emerald-900/40 transition hover:bg-emerald-400 w-full sm:w-auto"

                >

                  Custom Request

                </Link>

                <Link

                  to="/build-a-bid"

                  className="inline-flex justify-center items-center min-h-[48px] rounded-lg border border-white/25 bg-white/5 px-6 py-3 font-semibold text-white backdrop-blur transition hover:bg-white/10 w-full sm:w-auto"

                >

                  Build a Bid

                </Link>

                <Link

                  to="/login"

                  className="inline-flex justify-center items-center min-h-[44px] rounded-lg border border-white/25 bg-white/5 px-6 py-3 font-semibold text-white backdrop-blur transition hover:bg-white/10 w-full sm:w-auto"

                >

                  Sign in

                </Link>

                <a

                  href={COMPANY_PHONE_TEL}

                  className="inline-flex justify-center items-center min-h-[44px] rounded-lg border border-emerald-400/40 px-6 py-3 font-semibold text-emerald-200 transition hover:bg-emerald-500/10 w-full sm:w-auto md:hidden"

                >

                  Call {COMPANY_PHONE_DISPLAY}

                </a>

              </div>



              <p className="mt-6 text-base text-slate-200 hidden md:block">

                <a

                  href={COMPANY_PHONE_TEL}

                  className="font-semibold text-emerald-300 underline decoration-emerald-500/50 underline-offset-4 hover:text-emerald-200"

                >

                  Call {COMPANY_PHONE_DISPLAY}

                </a>

              </p>

              <p className="text-sm text-slate-400 mt-2">

                ID Number: 2622 Alarm Contracting Company

              </p>

              <p className="mt-2 text-sm text-slate-300">

                {COMPANY_ADDRESS_LINE}

              </p>

              <p className="mt-3 text-sm text-slate-300">

                <Link to="/service-area" className="font-semibold text-emerald-300 underline decoration-emerald-500/50 underline-offset-4 hover:text-emerald-200">

                  Service area

                </Link>

                {' '}from Selmer and Savannah north to Franklin and Nashville.

              </p>



              <ul className="mt-6 flex flex-wrap gap-2 justify-start md:justify-center" aria-label="Services">

                {SERVICE_LINES.map(

                  (service) => (

                    <li key={service.id}>

                      <Link
                        to={service.path}
                        className="inline-flex rounded-full border border-white/15 bg-white/5 px-3 py-2 text-sm font-medium text-slate-100 backdrop-blur hover:bg-white/10"
                      >

                        {service.title}

                      </Link>

                    </li>

                  )

                )}

              </ul>

            </div>



            <div data-testid="desktop-hero-logo" className="hidden md:block relative">

              <div className="absolute -inset-4 rounded-3xl bg-emerald-500/20 blur-3xl" aria-hidden />

              <BrandMark variant="hero" />

            </div>

          </div>

        </main>

      </section>



      <section

        data-testid="marketing-trust"

        className="border-b border-slate-200 bg-white"

      >

        <div className="max-w-6xl mx-auto px-4 py-8 md:px-8 md:py-10">

          <ul className="grid gap-6 md:grid-cols-3">

            {TRUST_ITEMS.map((item) => (

              <li key={item.label} className="flex gap-4 md:flex-col md:items-center md:text-center">

                <span className="mt-1 flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-emerald-100 text-emerald-700">

                  <svg aria-hidden className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>

                    <path strokeLinecap="round" strokeLinejoin="round" d="M4.5 12.75l6 6 9-13.5" />

                  </svg>

                </span>

                <div>

                  <p className="font-semibold text-slate-900">{item.label}</p>

                  <p className="mt-1 text-sm text-slate-600">{item.detail}</p>

                </div>

              </li>

            ))}

          </ul>

        </div>

      </section>



      <section data-testid="marketing-services" className="px-4 py-14 md:px-8 md:py-20">

        <div className="max-w-6xl mx-auto">

          <div className="max-w-2xl md:mx-auto md:text-center">

            <p className="text-sm font-semibold uppercase tracking-wide text-emerald-700">

              What we install

            </p>

            <h2 className="mt-2 text-2xl md:text-3xl font-bold text-slate-900">

              Complete security for homes &amp; businesses

            </h2>

            <p className="mt-3 text-slate-600 leading-relaxed">

              From a single door contact to full-building fire, access, networking, wiring, and automation — we design,

              install, and support solutions that fit your site and budget.

            </p>

          </div>



          <ul className="mt-10 grid gap-6 sm:grid-cols-2 lg:grid-cols-4">

            {SERVICE_LINES.map((service) => (

              <li key={service.id} className="flex">

                <Link

                  to={service.path}

                  className="group flex flex-1 flex-col rounded-2xl border border-emerald-200 bg-white p-6 shadow-md text-left md:text-center md:items-center"

                >

                  <span className="inline-flex h-12 w-12 items-center justify-center rounded-xl bg-slate-900 text-emerald-400 transition group-hover:bg-emerald-600 group-hover:text-white">

                    {service.icon}

                  </span>

                  <h3 className="mt-4 text-lg font-semibold text-slate-900">{service.title}</h3>

                  <p className="mt-2 flex-1 text-sm leading-relaxed text-slate-600">

                    {service.summary}

                  </p>

                </Link>

              </li>

            ))}

          </ul>

        </div>

      </section>



      <section className="px-4 pb-8 md:px-8">

        <div className="max-w-6xl mx-auto rounded-2xl border border-slate-200 bg-white p-8 md:p-10 shadow-sm md:text-center">

          <h2 className="text-xl md:text-2xl font-bold text-slate-900">

            Ready for a professional bid?

          </h2>

          <p className="mt-2 text-slate-600 max-w-2xl md:mx-auto">

            Share your floor plan, photos, or a short description of the job. We will review your

            project and respond with clear next steps — no pressure, no spam.

          </p>

          <div className="mt-6 flex flex-col gap-3 sm:flex-row md:justify-center">

            <Link

              to="/bid"

              className="inline-flex justify-center items-center min-h-[48px] rounded-lg bg-emerald-600 px-6 py-3 font-semibold text-white hover:bg-emerald-700"

            >

              Custom Request

            </Link>

            <a

              href={COMPANY_PHONE_TEL}

              className="inline-flex justify-center items-center min-h-[48px] rounded-lg border border-slate-300 px-6 py-3 font-semibold text-slate-800 hover:bg-slate-50"

            >

              Call {COMPANY_PHONE_DISPLAY}

            </a>

          </div>

        </div>

      </section>



      <section

        data-testid="marketing-cta-band"

        className="mt-4 bg-slate-900 px-4 py-12 md:px-8 text-white"

      >

        <div className="max-w-6xl mx-auto flex flex-col gap-6 md:items-center md:text-center">

          <div>

            <p className="text-emerald-400 text-sm font-semibold uppercase tracking-wide">

              {COMPANY_NAME}

            </p>

            <p className="mt-2 text-lg font-medium text-slate-100">

              Licensed alarm contracting across Middle Tennessee

            </p>

            <p className="mt-1 text-sm text-slate-400">

              Burglar · Fire · CCTV · Access control

            </p>

          </div>

          <Link

            to="/bid"

            className="inline-flex justify-center items-center min-h-[48px] rounded-lg bg-emerald-500 px-8 py-3 font-semibold text-slate-950 hover:bg-emerald-400 shrink-0"

          >

            Get started

          </Link>

        </div>

      </section>

    </div>

  );

}


