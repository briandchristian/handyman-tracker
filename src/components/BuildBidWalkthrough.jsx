/**
 * Public walkthrough at /build-a-bid.
 * The page opens on its own start screen. The first question asks which systems
 * the customer wants: Burglar alarm, Cameras, Access Control, or any mix.
 * A chosen system with no priced quick picks continues to Custom Request.
 * One question per screen, with the explanation under it.
 * The running total is the number the server returns. Part prices stay off this page.
 * Search engines list this page as an alarm system estimate. The title and the
 * heading use those words. Build a bid stays the eyebrow. The start screen
 * tells the customer they will see one total before they call, then says the
 * total follows the questions on the page, that the number is an estimate from license ID 2622,
 * that more than four cameras needs a custom bid, and which towns are covered.
 * It does not say that each part price is hidden.
 * A count of 0 is a finished answer and opens the package offer.
 * Opening that offer stores one first-party cookie and counts the person once.
 * Submit collects the same request as Custom Request and keeps this package on the bid.
 * After it is sent, the page shows the success message and a Home button.
 * More than 4 cameras asks for a custom bid and is left out of the total.
 * The title and description match the sitemap.
 * The start screen prints the questions in the first HTML response. A failed
 * load leaves that text in place. The load error appears only after Start.
 */
import { useEffect, useState } from 'react';
import axios from 'axios';
import { useNavigate } from 'react-router-dom';
import API_BASE_URL from '../config/api';
import AuthShell from './AuthShell';
import FormStatus from './FormStatus';
import Seo from './Seo';
import { INDEXABLE_PAGES } from '../seo/siteMetadata';
import { formatPhoneNumber } from '../utils/phoneFormat';
import { BUILD_BID_PRICE_DISCLAIMER, BUILD_BID_SYSTEMS, crawlableBuildBidQuestions, normalizeBuildBidCategories, offeredBuildBidSystems, stepsForBuildBidSelection } from '../utils/buildBid';
import { finishCookie, finishVisitorToRecord } from '../utils/buildBidFinish';

function PackageOffer({ offer, onBack, onSubmit }) {
  const company = [offer?.companyNameLine1, offer?.companyNameLine2, offer?.companyNameLine3]
    .filter(Boolean)
    .join(' ');
  const lines = Array.isArray(offer?.lines) ? offer.lines : [];
  const included = Array.isArray(offer?.includedItems) ? offer.includedItems : [];
  return (
    <div className="space-y-4 text-white">
      {offer?.logo ? <img src={offer.logo} alt="" className="h-16 w-auto" /> : null}
      {company ? <p className="text-lg font-semibold">{company}</p> : null}
      {offer?.license ? <p>{offer.license}</p> : null}
      {offer?.phone ? <p>{offer.phone}</p> : null}
      <h2 className="text-xl font-semibold">Your package</h2>
      {lines.length ? (
        <ul className="space-y-2">
          {lines.map((line) => (
            <li key={`${line.quantity}-${line.text}`}>{line.quantity} {line.text}</li>
          ))}
        </ul>
      ) : (
        <p>No equipment selected.</p>
      )}
      <p className="text-lg font-semibold">
        {offer?.bidAmountLabel || 'Bid Amount'} {money(offer?.total)}
      </p>
      <p className="text-sm text-slate-200">{BUILD_BID_PRICE_DISCLAIMER}</p>
      {offer?.includedHeading ? <h3 className="font-semibold">{offer.includedHeading}</h3> : null}
      {included.length ? (
        <ul className="space-y-1">
          {included.map((item) => <li key={item}>{item}</li>)}
        </ul>
      ) : null}
      <div className="flex gap-2">
        <button type="button" className="btn-secondary min-h-11 flex-1" onClick={onBack}>
          Back
        </button>
        <button type="button" className="btn-primary min-h-11 flex-1" onClick={onSubmit}>
          Submit
        </button>
      </div>
    </div>
  );
}

function PackageRequest({ offer, status, onChange, onSubmit, onBack }) {
  return (
    <div className="space-y-4">
      <h2 className="text-xl font-semibold text-white">Request a Bid</h2>
      <div className="card-surface p-5 text-left text-slate-900">
        <FormStatus message={status.message} tone={status.tone} />
        <div className="space-y-3">
          <label className="block">
            <span className="field-label">Name</span>
            <input className="field" type="text" autoComplete="name" placeholder="Your Name *" value={offer.name} onChange={(event) => onChange('name', event.target.value)} />
          </label>
          <label className="block">
            <span className="field-label">Email</span>
            <input className="field" type="email" autoComplete="email" placeholder="Email *" value={offer.email} onChange={(event) => onChange('email', event.target.value)} />
          </label>
          <label className="block">
            <span className="field-label">Phone</span>
            <input className="field" type="tel" autoComplete="tel" placeholder="Phone (XXX-XXX-XXXX) *" value={offer.phone} maxLength="12" onChange={(event) => onChange('phone', formatPhoneNumber(event.target.value))} />
          </label>
          <label className="block">
            <span className="field-label">Address <span className="font-normal text-slate-500">(optional)</span></span>
            <input className="field" type="text" autoComplete="street-address" placeholder="Address (optional)" value={offer.address} onChange={(event) => onChange('address', event.target.value)} />
          </label>
          <label className="block">
            <span className="field-label">Bid name</span>
            <input className="field" type="text" placeholder="Bid name *" value={offer.projectName} onChange={(event) => onChange('projectName', event.target.value)} />
          </label>
          <label className="block">
            <span className="field-label">Description</span>
            <textarea className="field h-24 resize-none" placeholder="Bid description *" value={offer.projectDescription} onChange={(event) => onChange('projectDescription', event.target.value)} />
          </label>
        </div>
      </div>
      <div className="flex gap-2">
        <button type="button" className="btn-secondary min-h-11 flex-1" onClick={onBack}>
          Back
        </button>
        <button type="button" className="btn-primary min-h-11 flex-1" onClick={onSubmit}>
          Submit Bid Request
        </button>
      </div>
    </div>
  );
}

function categoryPrompt(categories, offered) {
  const labels = categories
    .filter((system) => offered.includes(system.id))
    .map((system) => system.label);
  if (!labels.length) return 'Choose a system.';
  if (labels.length === 1) return `Choose ${labels[0]}.`;
  return `Choose ${labels.join(', ')}, or any combination.`;
}

const BUILD_BID_PAGE = INDEXABLE_PAGES.find((page) => page.path === '/build-a-bid');

function EstimateNotes() {
  return (
    <section className="space-y-3 text-left text-sm leading-relaxed text-slate-200" aria-labelledby="estimate-includes">
      <h2 id="estimate-includes" className="text-base font-semibold text-white">What the total includes</h2>
      <p>
        The total is one estimate for the questions listed above. It comes from Christian Security Services, Tennessee alarm contracting company ID 2622, and it can change after we see the building. More than four cameras needs a custom bid.
      </p>
      <p>
        We install across Middle Tennessee, from Selmer and Savannah through Columbia to Franklin and Nashville.
      </p>
    </section>
  );
}

function money(value) {
  const amount = Number(value);
  const safe = Number.isFinite(amount) ? amount : 0;
  return safe.toLocaleString('en-US', { style: 'currency', currency: 'USD' });
}

export default function BuildBidWalkthrough() {
  const navigate = useNavigate();
  const [steps, setSteps] = useState(null);
  const [categories, setCategories] = useState(() => BUILD_BID_SYSTEMS.map((system) => ({ ...system })));
  const [systems, setSystems] = useState(() => offeredBuildBidSystems(undefined));
  const [started, setStarted] = useState(false);
  const [choosing, setChoosing] = useState(true);
  const [selected, setSelected] = useState([]);
  const [active, setActive] = useState([]);
  const [choiceError, setChoiceError] = useState('');
  const [index, setIndex] = useState(0);
  const [answers, setAnswers] = useState({});
  const [total, setTotal] = useState(0);
  const [error, setError] = useState('');
  const [loadError, setLoadError] = useState('');
  const [loadFailed, setLoadFailed] = useState(false);
  const [showingOffer, setShowingOffer] = useState(false);
  const [requesting, setRequesting] = useState(false);
  const [packageOffer, setPackageOffer] = useState(null);
  const [requestForm, setRequestForm] = useState({
    name: '',
    email: '',
    phone: '',
    address: '',
    projectName: '',
    projectDescription: '',
  });
  const [requestStatus, setRequestStatus] = useState({ message: '', tone: 'error' });

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await axios.get(`${API_BASE_URL}/api/build-bid`);
        if (cancelled) return;
        setSteps(Array.isArray(res.data?.steps) ? res.data.steps : []);
        const catalog = normalizeBuildBidCategories(res.data?.categories).value;
        setCategories(catalog);
        setSystems(offeredBuildBidSystems(res.data?.systems, catalog));
      } catch (err) {
        console.error('Error loading build-a-bid questions:', err);
        if (!cancelled) setLoadFailed(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!steps?.length) return undefined;
    let cancelled = false;
    (async () => {
      try {
        const res = await axios.post(`${API_BASE_URL}/api/build-bid/total`, { answers });
        if (cancelled) return;
        const amount = Number(res.data?.total);
        setTotal(Number.isFinite(amount) ? amount : 0);
        setError(res.data?.error || '');
      } catch (err) {
        console.error('Error totaling build-a-bid:', err);
        if (!cancelled) setError('The total could not be updated.');
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [answers, steps]);

  const setAnswer = (id, value) => {
    setAnswers((current) => ({ ...current, [id]: value }));
  };

  const toggleSystem = (id) => {
    setChoiceError('');
    setSelected((current) => (
      current.includes(id) ? current.filter((item) => item !== id) : [...current, id]
    ));
  };

  const recordFinish = async () => {
    let optedOut = false;
    try {
      optedOut = localStorage.getItem('privacyOptOut') === '1';
    } catch {
      optedOut = false;
    }
    const visitor = finishVisitorToRecord({
      cookie: document.cookie,
      optedOut,
      visitor: crypto.randomUUID(),
    });
    if (!visitor) return;
    try {
      const res = await axios.post(`${API_BASE_URL}/api/build-bid/finish`, { visitor });
      if (res.data?.counted === true || res.data?.counted === false) {
        document.cookie = finishCookie(visitor);
      }
    } catch (err) {
      console.error('Error recording a finished bid:', err);
    }
  };

  const submitRequest = async () => {
    try {
      const res = await axios.post(`${API_BASE_URL}/api/customer-bid`, {
        name: requestForm.name,
        email: requestForm.email,
        phone: requestForm.phone,
        address: requestForm.address,
        projectName: requestForm.projectName,
        projectDescription: requestForm.projectDescription,
        packageOffer,
      });
      if (typeof window.fbq === 'function') {
        window.fbq('track', 'Lead');
      }
      setRequestStatus({
        message: 'Bid request submitted successfully! We will contact you soon.',
        tone: 'success',
      });
      setRequestForm({
        name: '',
        email: '',
        phone: '',
        address: '',
        projectName: '',
        projectDescription: '',
      });
    } catch (err) {
      const message = err.response
        ? (err.response?.data?.msg || 'Failed to submit bid request')
        : 'Cannot connect to the server. Check your internet connection or try again shortly.';
      setRequestStatus({ message, tone: 'error' });
    }
  };

  const openOffer = async () => {
    if (error) return;
    try {
      const res = await axios.post(`${API_BASE_URL}/api/build-bid/offer`, { answers });
      setPackageOffer(res.data && typeof res.data === 'object' ? res.data : null);
      setShowingOffer(true);
      recordFinish();
    } catch (err) {
      console.error('Error opening the build-a-bid offer:', err);
      setError('The offer could not be opened.');
    }
  };

  const continueFromChoice = () => {
    const next = stepsForBuildBidSelection(selected, steps || [], categories);
    if (next.redirect) {
      navigate(next.redirect);
      return;
    }
    if (!next.ok) {
      setChoiceError(next.error);
      return;
    }
    const ids = new Set(next.steps.map((item) => item.id));
    setAnswers((current) => Object.fromEntries(Object.entries(current).filter(([id]) => ids.has(id))));
    setActive(next.steps);
    setIndex(0);
    setChoosing(false);
  };

  const step = active[index] || null;
  const preview = started || (Array.isArray(steps) && steps.length === 0)
    ? []
    : crawlableBuildBidQuestions(steps);

  return (
    <>
      <Seo
        title={BUILD_BID_PAGE.title}
        description={BUILD_BID_PAGE.description}
        path="/build-a-bid"
      />
      <AuthShell
        eyebrow="Build a bid"
        title="Alarm system estimate"
        subtitle="Price an alarm system for your building and see one total before you call."
        contentTestId="build-bid-main"
      >
        {!started ? (
          <div className="space-y-4">
            {preview.length ? (
              <ul className="space-y-3 text-left" aria-label="Questions">
                {preview.map((item, index) => (
                  <li key={`${item.question}-${index}`}>
                    <p className="font-semibold text-white">{item.question}</p>
                    {item.explanation ? <p className="mt-1 text-sm text-slate-200">{item.explanation}</p> : null}
                  </li>
                ))}
              </ul>
            ) : null}
            {steps && steps.length === 0 ? (
              <p className="text-slate-200">No questions are ready yet.</p>
            ) : null}
            {loadError ? <p role="alert">{loadError}</p> : null}
            {(steps || loadFailed) ? (
              <button
                type="button"
                className="btn-primary min-h-11 w-full"
                onClick={() => {
                  if (loadFailed || steps == null) {
                    setLoadError('Failed to load the questions.');
                    return;
                  }
                  setStarted(true);
                }}
              >
                Start
              </button>
            ) : null}
            {preview.length ? <EstimateNotes /> : null}
          </div>
        ) : null}
        {started && choosing ? (
          <div className="space-y-4">
            <p className="text-sm text-emerald-100">Question 1</p>
            <div>
              <h2 className="text-xl font-semibold">What are you looking for?</h2>
              <p className="mt-2 text-slate-200">
                {categoryPrompt(categories, systems)}
              </p>
            </div>
            <div className="space-y-2" role="group" aria-label="Systems">
              {categories.filter((system) => systems.includes(system.id)).map((system) => (
                <label key={system.id} className="flex min-h-11 items-center gap-3 rounded-lg border border-white/30 bg-white/10 px-3 text-white">
                  <input
                    type="checkbox"
                    checked={selected.includes(system.id)}
                    onChange={() => toggleSystem(system.id)}
                  />
                  {system.label}
                </label>
              ))}
            </div>
            {choiceError ? (
              <p role="alert" className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-950">
                {choiceError}
              </p>
            ) : null}
            <button type="button" className="btn-primary min-h-11 w-full" onClick={continueFromChoice}>
              Continue
            </button>
          </div>
        ) : null}
        {started && !choosing && showingOffer && requesting && requestStatus.tone === 'success' ? (
          <div className="space-y-4">
            <p role="status" className="text-lg font-semibold text-white">
              {requestStatus.message}
            </p>
            <button type="button" className="btn-primary min-h-11 w-full" onClick={() => navigate('/')}>
              Home
            </button>
          </div>
        ) : null}
        {started && !choosing && showingOffer && requesting && requestStatus.tone !== 'success' ? (
          <PackageRequest
            offer={requestForm}
            status={requestStatus}
            onChange={(field, value) => setRequestForm((current) => ({ ...current, [field]: value }))}
            onSubmit={submitRequest}
            onBack={() => setRequesting(false)}
          />
        ) : null}
        {started && !choosing && showingOffer && !requesting ? (
          <PackageOffer
            offer={packageOffer}
            onBack={() => setShowingOffer(false)}
            onSubmit={() => setRequesting(true)}
          />
        ) : null}
        {started && !choosing && step && !showingOffer ? (
          <div className="space-y-4">
            <p className="text-sm text-emerald-100">
              Question {index + 2} of {active.length + 1}
            </p>
            <div>
              <h2 className="text-xl font-semibold">{step.question}</h2>
              {step.explanation ? <p className="mt-2 text-slate-200">{step.explanation}</p> : null}
            </div>
            {step.answer === 'yes-no' ? (
              <div className="flex gap-2" role="group" aria-label="Answer">
                <button
                  type="button"
                  className={`min-h-11 flex-1 rounded-lg border px-3 font-semibold ${
                    answers[step.id] === 'yes'
                      ? 'border-emerald-300 bg-emerald-500 text-white'
                      : 'border-white/30 bg-white/10 text-white'
                  }`}
                  aria-pressed={answers[step.id] === 'yes'}
                  onClick={() => setAnswer(step.id, 'yes')}
                >
                  Yes
                </button>
                <button
                  type="button"
                  className={`min-h-11 flex-1 rounded-lg border px-3 font-semibold ${
                    answers[step.id] === 'no'
                      ? 'border-emerald-300 bg-emerald-500 text-white'
                      : 'border-white/30 bg-white/10 text-white'
                  }`}
                  aria-pressed={answers[step.id] === 'no'}
                  onClick={() => setAnswer(step.id, 'no')}
                >
                  No
                </button>
              </div>
            ) : (
              <label className="block">
                <span className="field-label text-slate-200">How many</span>
                <input
                  className="field mt-1"
                  type="number"
                  min="0"
                  step="1"
                  inputMode="numeric"
                  value={answers[step.id] ?? ''}
                  onChange={(event) => setAnswer(step.id, event.target.value)}
                />
              </label>
            )}
            {error ? (
              <p role="alert" className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-950">
                {error}
              </p>
            ) : null}
            <p role="status" className="text-lg font-semibold text-white">
              Running total {money(total)}
            </p>
            <div className="flex gap-2">
              <button
                type="button"
                className="btn-secondary min-h-11 flex-1"
                onClick={() => {
                  if (index === 0) setChoosing(true);
                  else setIndex(index - 1);
                }}
              >
                Back
              </button>
              {index < active.length - 1 ? (
                <button type="button" className="btn-primary min-h-11 flex-1" onClick={() => setIndex(index + 1)}>
                  Next
                </button>
              ) : (
                <button type="button" className="btn-primary min-h-11 flex-1" onClick={openOffer}>
                  See the offer
                </button>
              )}
            </div>
          </div>
        ) : null}
      </AuthShell>
    </>
  );
}
