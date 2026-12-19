import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  COMPANY_ADDRESS_LINE,
  COMPANY_NAME,
  COMPANY_PHONE_DISPLAY,
  COMPANY_PHONE_TEL,
} from '../constants/companyContact';
import { SERVICES } from '../seo/siteMetadata';

/**
 * Public footer on marketing, bid, login, and other logged-out pages.
 * It repeats the Leoma name, address, and phone, and links every service
 * page, the service area, Custom Request, and Build a Bid.
 * Your Privacy Choices sits beside the privacy policy link and opens a
 * dialog. Opting out calls updateUserPrivacyPreferences(true).
 */
export default function PublicFooter() {
  const [open, setOpen] = useState(false);
  const [optedOut, setOptedOut] = useState(() => {
    try {
      return localStorage.getItem('privacyOptOut') === '1';
    } catch {
      return false;
    }
  });

  useEffect(() => {
    if (!open) return undefined;
    function onKey(event) {
      if (event.key === 'Escape') setOpen(false);
    }
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open]);

  function optOut() {
    if (typeof window.updateUserPrivacyPreferences === 'function') {
      window.updateUserPrivacyPreferences(true);
    }
    setOptedOut(true);
  }

  return (
    <footer className="border-t border-slate-200 bg-slate-100 px-4 py-8 md:px-8 text-sm text-slate-600">
      <div className="max-w-6xl mx-auto flex flex-col gap-4 md:items-center md:text-center">
        <p className="font-medium text-slate-800">{COMPANY_NAME}</p>
        <p>{COMPANY_ADDRESS_LINE}</p>
        <p>
          <a href={COMPANY_PHONE_TEL} className="font-medium text-slate-700 hover:text-emerald-700">
            {COMPANY_PHONE_DISPLAY}
          </a>
        </p>
        <nav aria-label="Services" className="flex flex-wrap justify-center gap-x-3 gap-y-2">
          {SERVICES.map((service) => (
            <Link
              key={service.slug}
              to={service.path}
              className="font-medium text-slate-700 hover:text-emerald-700"
            >
              {service.cardTitle}
            </Link>
          ))}
        </nav>
        <p className="flex flex-wrap justify-center gap-x-3 gap-y-2">
          <Link to="/service-area" className="font-medium text-slate-700 hover:text-emerald-700">
            Service area
          </Link>
          <Link to="/bid" className="font-medium text-slate-700 hover:text-emerald-700">
            Custom Request
          </Link>
          <Link to="/build-a-bid" className="font-medium text-slate-700 hover:text-emerald-700">
            Build a Bid
          </Link>
        </p>
        <p>© {new Date().getFullYear()} {COMPANY_NAME}. ID 2622 Alarm Contracting Company.</p>
        <p className="text-slate-500">
          <Link to="/login" className="font-medium text-slate-700 hover:text-emerald-700">
            Customer &amp; staff sign in
          </Link>
          <span className="mx-2" aria-hidden="true">
            ·
          </span>
          <Link to="/privacy-policy" className="font-medium text-slate-700 hover:text-emerald-700">
            Privacy policy
          </Link>
          <span className="mx-2" aria-hidden="true">
            ·
          </span>
          <button
            type="button"
            onClick={() => setOpen(true)}
            className="font-medium text-slate-700 hover:text-emerald-700"
          >
            Your Privacy Choices
          </button>
        </p>
      </div>
      {open ? (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/50 p-4 sm:items-center"
          onClick={() => setOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="privacy-choices-title"
            className="w-full max-w-md rounded-2xl bg-white p-6 text-left text-slate-800 shadow-lg"
            onClick={(event) => event.stopPropagation()}
          >
            <h2 id="privacy-choices-title" className="text-xl font-bold text-slate-900">
              Your Privacy Choices
            </h2>
            <p className="mt-3 leading-relaxed">
              Opt out of targeted data sharing on this browser. That tells Google to deny analytics
              and ad consent, including personalized advertising.
            </p>
            {optedOut ? (
              <p className="mt-4 font-medium text-slate-900">
                You opted out of targeted data sharing on this browser.
              </p>
            ) : (
              <button
                type="button"
                onClick={optOut}
                className="mt-5 inline-flex min-h-[48px] items-center rounded-lg bg-slate-900 px-4 font-semibold text-white hover:bg-slate-800"
              >
                Opt out of targeted data sharing
              </button>
            )}
            <div className="mt-4">
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="font-medium text-slate-700 hover:text-emerald-700"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </footer>
  );
}
