import { Link, useParams } from 'react-router-dom';
import NotFound from './NotFound';
import PublicNav from './PublicNav';
import Seo from './Seo';
import {
  COMPANY_NAME,
  COMPANY_PHONE_DISPLAY,
  COMPANY_PHONE_TEL,
} from '../constants/companyContact';
import { SERVICES, SITE_ORIGIN, canonicalUrl, relatedServices } from '../seo/siteMetadata';

/**
 * One indexable page per service. Copy is specific to the trade.
 * Each page lists related services and answers a few questions.
 * The other service pages link to church security.
 * Each page also links to Custom Request, the estimate, the service area, and the phone.
 * Burglar alarms, cameras, and church security name that link "See an alarm estimate".
 * The other services keep the Build a Bid label.
 * Unknown slugs use the shared not-found page (noindex, no canonical).
 * They are not listed in the sitemap, and the host returns 404.html for them.
 */
export default function ServiceDetail() {
  const { slug } = useParams();
  const service = SERVICES.find((item) => item.slug === slug);

  if (!service) {
    return <NotFound />;
  }

  const faqs = Array.isArray(service.faqs) ? service.faqs : [];
  const related = relatedServices(service);
  const estimateLinkName = service.slug === 'burglar-alarms' || service.slug === 'cctv' || service.slug === 'church-security'
    ? 'See an alarm estimate'
    : 'Build a Bid';
  const jsonLd = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'Service',
        name: service.h1,
        serviceType: service.cardTitle,
        description: service.description,
        url: canonicalUrl(service.path),
        provider: {
          '@type': 'HomeAndConstructionBusiness',
          name: COMPANY_NAME,
          url: `${SITE_ORIGIN}/`,
          telephone: '+1-931-279-7879',
        },
        areaServed: 'Middle Tennessee',
      },
      {
        '@type': 'FAQPage',
        mainEntity: faqs.map((faq) => ({
          '@type': 'Question',
          name: faq.question,
          acceptedAnswer: {
            '@type': 'Answer',
            text: faq.answer,
          },
        })),
      },
    ],
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <Seo
        title={service.title}
        description={service.description}
        path={service.path}
        jsonLd={jsonLd}
      />
      <PublicNav />
      <main className="max-w-3xl mx-auto px-4 py-12 md:py-16">
        <p className="text-sm font-semibold uppercase tracking-wide text-emerald-700">
          {COMPANY_NAME}
        </p>
        <h1 className="mt-2 text-3xl md:text-4xl font-bold tracking-tight">{service.h1}</h1>
        <p className="mt-4 text-lg text-slate-700 leading-relaxed">{service.lead}</p>
        <div className="mt-8 space-y-4 text-slate-700 leading-relaxed">
          {service.paragraphs.map((paragraph) => (
            <p key={paragraph}>{paragraph}</p>
          ))}
        </div>
        {related.length ? (
          <section className="mt-10" aria-labelledby="related-services">
            <h2 id="related-services" className="text-xl font-bold text-slate-900">Related services</h2>
            <ul className="mt-3 space-y-2">
              {related.map((item) => (
                <li key={item.slug}>
                  <Link to={item.path} className="font-semibold text-emerald-700 hover:text-emerald-800">
                    {item.cardTitle}
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        ) : null}
        {faqs.length ? (
          <section className="mt-10" aria-labelledby="service-questions">
            <h2 id="service-questions" className="text-xl font-bold text-slate-900">Questions</h2>
            <div className="mt-4 space-y-6">
              {faqs.map((faq) => (
                <div key={faq.question}>
                  <h3 className="text-lg font-semibold text-slate-900">{faq.question}</h3>
                  <p className="mt-2 text-slate-700 leading-relaxed">{faq.answer}</p>
                </div>
              ))}
            </div>
          </section>
        ) : null}
        <p className="mt-8">
          <Link to="/service-area" className="font-semibold text-emerald-700 hover:text-emerald-800">
            See the Middle Tennessee service area
          </Link>
        </p>
        <div className="mt-8 flex flex-col gap-3 sm:flex-row">
          <Link
            to="/bid"
            className="inline-flex justify-center items-center min-h-[48px] rounded-lg bg-emerald-600 px-6 py-3 font-semibold text-white hover:bg-emerald-700"
          >
            Request a bid
          </Link>
          <Link
            to="/build-a-bid"
            className="inline-flex justify-center items-center min-h-[48px] rounded-lg border border-emerald-600 px-6 py-3 font-semibold text-emerald-800 hover:bg-emerald-50"
          >
            {estimateLinkName}
          </Link>
          <a
            href={COMPANY_PHONE_TEL}
            className="inline-flex justify-center items-center min-h-[48px] rounded-lg border border-slate-300 px-6 py-3 font-semibold text-slate-800 hover:bg-slate-50"
          >
            Call {COMPANY_PHONE_DISPLAY}
          </a>
        </div>
      </main>
    </div>
  );
}
