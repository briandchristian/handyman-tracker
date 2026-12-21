/**
 * A build-a-bid step is one public question.
 * The printed sentence is the only line language on the result.
 * The quick pick's price is hidden. The customer sees a running total,
 * then one system total. More than 4 cameras needs a custom bid. A yes or no question is one or none.
 * A step with no priced quick pick is not offered.
 * A count of 0 opens the package page with one total.
 */

import { normalizeBidTemplate } from '../bidTemplate';
import { priceFromPaid } from '../linePrice';
import {
  CAMERA_LIMIT,
  attachQuickPick,
  buildBidResult,
  normalizeBuildBidStep,
  orderBuildBidSteps,
  customerBuildBidSteps,
  customerBuildBidTotal,
  linkQuickPicks,
  moveBuildBidStep,
  buildBidCategoryId,
  normalizeBuildBidCategories,
  offeredBuildBidSystems,
  BUILD_BID_PRICE_DISCLAIMER,
  customerPackageCopy,
  publicBuildBidOffer,
  publicBuildBidSteps,
  readBuildBidAnswer,
  readBuildBidSystem,
  runningTotal,
  starterBuildBidSteps,
  stepsForBuildBidSelection,
  crawlableBuildBidQuestions,
} from '../buildBid';

const door = {
  id: 'doors',
  question: ' How many doors do you have? ',
  explanation: ' These are the egress doors in the building. ',
  line: ' Door contacts on the egress doors. ',
  answer: 'count',
  max: 20,
  sortOrder: 1,
};

const camera = {
  id: 'cameras',
  question: 'How many cameras do you need?',
  explanation: 'Cameras watch the doors and the approach to the building.',
  line: 'Cameras covering the doors and approaches.',
  answer: 'count',
  cameras: true,
  max: 12,
  sortOrder: 0,
};

const thermostat = {
  id: 'thermostat',
  question: 'Do you need a thermostat?',
  explanation: 'One thermostat can follow the alarm schedule.',
  line: 'Thermostat on the alarm schedule.',
  answer: 'yes-no',
  sortOrder: 2,
};

const picks = [
  { _id: 'pick-door', description: 'Door contact SKU', sku: 'DC-1', price: 32.5, paid: 13 },
  { _id: 'pick-camera', description: 'Dome camera', sku: 'CAM-4', price: 180, paid: 90 },
  { _id: 'pick-stat', description: 'Thermostat', sku: 'T-1', price: 75.25, paid: 40 },
];

function ready(step, pick) {
  const normalized = normalizeBuildBidStep(step);
  expect(normalized.ok).toBe(true);
  const attached = attachQuickPick(normalized.value, pick);
  expect(attached.ok).toBe(true);
  return attached.value;
}

describe('build a bid', () => {
  test('crawlable questions are the public wording search engines can read before Start', () => {
    expect(crawlableBuildBidQuestions().map((step) => step.question)).toEqual([
      'How many Keypads do you want?',
      'How many doors do you have?',
      'How many motion detectors do you need?',
      'How many smoke detectors do you need?',
      'How many glassbreak detectors do you need?',
      'Do you need a thermostat?',
      'How many cameras do you need?',
    ]);
    expect(crawlableBuildBidQuestions()[1].explanation).toBe(
      'Count the egress doors people use to enter or leave the building.'
    );
    expect(Object.keys(crawlableBuildBidQuestions()[0]).sort()).toEqual(['explanation', 'question']);

    expect(crawlableBuildBidQuestions([
      {
        question: ' How many doors? ',
        explanation: ' Egress doors. ',
        line: 'Door contacts on the egress doors.',
        sku: 'DC-1',
        paid: 13,
        price: 32.5,
      },
    ])).toEqual([{ question: 'How many doors?', explanation: 'Egress doors.' }]);
    expect(crawlableBuildBidQuestions([])).toEqual([]);
  });

  test('starter questions start with the keypad, then doors, motion, smoke, glass, a thermostat, and cameras', () => {
    const steps = starterBuildBidSteps();

    expect(steps.map((step) => step.id)).toEqual([
      'keypads',
      'doors',
      'motions',
      'smokes',
      'glassbreaks',
      'thermostat',
      'cameras',
    ]);
    expect(steps.every((step) => step.quickPickId === '')).toBe(true);
    expect(JSON.stringify(steps)).not.toContain('"price"');

    expect(steps[0].question).toBe('How many Keypads do you want?');
    expect(steps[0].explanation).toMatch(/master bedroom/i);
    expect(steps[0].line).toBe('Keypad in the kitchen, or living room.');
    expect(steps[0].answer).toBe('count');
    expect(steps[0].system).toBe('burglar');
    expect(steps[0].sortOrder).toBe(0);

    expect(steps[1].question).toBe('How many doors do you have?');
    expect(steps[1].explanation).toMatch(/egress/i);
    expect(steps[1].answer).toBe('count');
    expect(steps[1].system).toBe('burglar');
    expect(steps[5].system).toBe('burglar');
    expect(steps[6].system).toBe('cameras');

    expect(steps[2].question).toBe('How many motion detectors do you need?');
    expect(steps[2].explanation).toMatch(/living room/i);
    expect(steps[2].explanation).toMatch(/ground/i);

    expect(steps[3].question).toBe('How many smoke detectors do you need?');
    expect(steps[3].explanation).toMatch(/bedroom/i);

    expect(steps[4].question).toMatch(/glassbreak/i);
    expect(steps[5].answer).toBe('yes-no');
    expect(steps[5].max).toBe(1);

    expect(steps[6].cameras).toBe(true);
    expect(steps[6].max).toBe(4);
    expect(steps[6].explanation).toMatch(/custom bid/i);
  });

  test('keeps the question, the explanation, and the sentence that prints', () => {
    expect(normalizeBuildBidStep(door)).toEqual({
      ok: true,
      value: {
        id: 'doors',
        question: 'How many doors do you have?',
        explanation: 'These are the egress doors in the building.',
        line: 'Door contacts on the egress doors.',
        answer: 'count',
        max: 20,
        cameras: false,
        system: 'burglar',
        quickPickId: '',
        quickPickIds: [],
        sortOrder: 1,
      },
    });
  });

  test('refuses a step with no question or no printed sentence', () => {
    expect(normalizeBuildBidStep({ ...door, question: '  ' }).error).toBe('Enter a question');
    expect(normalizeBuildBidStep({ ...door, line: '' }).error).toBe(
      'Enter the sentence that prints on the bid'
    );
    expect(normalizeBuildBidStep({ ...door, id: '' }).error).toBe('Enter a step id');
  });

  test('a camera step stops at 4 even when a higher maximum is typed', () => {
    const normalized = normalizeBuildBidStep(camera);
    expect(normalized.ok).toBe(true);
    expect(normalized.value.cameras).toBe(true);
    expect(normalized.value.max).toBe(CAMERA_LIMIT);
    expect(CAMERA_LIMIT).toBe(4);
  });

  test('a lower camera maximum is kept', () => {
    expect(normalizeBuildBidStep({ ...camera, max: 2 }).value.max).toBe(2);
  });

  test('a yes or no question is one device or none', () => {
    const normalized = normalizeBuildBidStep(thermostat);
    expect(normalized.value.answer).toBe('yes-no');
    expect(normalized.value.max).toBe(1);
    expect(normalizeBuildBidStep({ ...door, answer: 'maybe' }).error).toBe(
      'Choose a count or a yes or no question'
    );
  });

  test('keeps the offered systems in Burglar, Cameras, Access Control order', () => {
    expect(offeredBuildBidSystems(undefined)).toEqual(['burglar', 'cameras', 'access']);
    expect(offeredBuildBidSystems(['access', 'burglar', 'nope'])).toEqual(['burglar', 'access']);
    expect(offeredBuildBidSystems([])).toEqual([]);
  });

  test('renames a category, adds one, and rejects a blank or repeated name', () => {
    const catalog = normalizeBuildBidCategories([
      { id: 'burglar', label: 'Intrusion' },
      { label: 'Fire alarm' },
    ]);
    expect(catalog).toEqual({
      ok: true,
      value: [
        { id: 'burglar', label: 'Intrusion' },
        { id: 'fire-alarm', label: 'Fire alarm' },
      ],
    });
    expect(buildBidCategoryId('Fire alarm', ['fire-alarm'])).toBe('fire-alarm-2');
    expect(normalizeBuildBidCategories([{ label: '  ' }]).error).toBe('Enter a category name.');
    expect(normalizeBuildBidCategories([]).error).toBe('Add at least one category.');
    expect(normalizeBuildBidCategories([{ label: 'Cameras' }, { label: 'cameras' }]).error).toBe(
      'Category names must be different.'
    );
    expect(offeredBuildBidSystems(['fire-alarm'], catalog.value)).toEqual(['fire-alarm']);
    expect(readBuildBidSystem('Fire alarm')).toBe('fire-alarm');
    expect(stepsForBuildBidSelection(
      ['fire-alarm'],
      [{ id: 'smokes', system: 'fire-alarm' }],
      catalog.value
    ).ok).toBe(true);
  });

  test('moves a saved question above another', () => {
    const list = [
      { id: 'doors', question: 'How many doors do you have?', sortOrder: 0 },
      { id: 'cameras', question: 'How many cameras do you need?', sortOrder: 1 },
    ];
    const moved = moveBuildBidStep(list, 'cameras', 'doors', 'above');
    expect(moved.map((step) => step.id)).toEqual(['cameras', 'doors']);
    expect(moved.map((step) => step.sortOrder)).toEqual([0, 1]);
    expect(moveBuildBidStep(list, 'doors', 'doors', 'below')).toEqual(orderBuildBidSteps(list));
  });

  test('orders saved positions first', () => {
    const steps = [
      normalizeBuildBidStep({ ...thermostat, sortOrder: null }).value,
      normalizeBuildBidStep(door).value,
      normalizeBuildBidStep(camera).value,
    ];
    expect(orderBuildBidSteps(steps).map((step) => step.id)).toEqual([
      'cameras',
      'doors',
      'thermostat',
    ]);
  });

  test('attaches a priced quick pick and refuses one without a price', () => {
    const step = normalizeBuildBidStep(door).value;
    expect(attachQuickPick(step, picks[0]).value.quickPickId).toBe('pick-door');
    expect(attachQuickPick(step, { _id: 'bare', price: '' }).error).toBe(
      'That quick pick has no price'
    );
    expect(attachQuickPick(step, null).error).toBe('Choose a quick pick with a price');
  });

  test('the public list hides prices and skips a step with no quick pick', () => {
    const offered = ready(door, picks[0]);
    const hidden = normalizeBuildBidStep(camera).value;
    const published = publicBuildBidSteps([hidden, offered]);

    expect(published).toEqual([
      {
        id: 'doors',
        question: 'How many doors do you have?',
        explanation: 'These are the egress doors in the building.',
        answer: 'count',
        max: 20,
        cameras: false,
        system: 'burglar',
      },
    ]);
    expect(JSON.stringify(published)).not.toContain('32.5');
    expect(JSON.stringify(published)).not.toContain('DC-1');
    expect(published[0].line).toBeUndefined();
    expect(published[0].quickPickId).toBeUndefined();
  });

  test('counts a whole number up to the maximum', () => {
    const step = ready(door, picks[0]);
    expect(readBuildBidAnswer(step, 3)).toEqual({ ok: true, quantity: 3 });
    expect(readBuildBidAnswer(step, '').quantity).toBe(0);
    expect(readBuildBidAnswer(step, 21).error).toBe('Enter 20 or fewer');
    expect(readBuildBidAnswer(step, 1.5).error).toBe('Enter a whole number');
  });

  test('more than 4 cameras asks for a custom bid', () => {
    const step = ready(camera, picks[1]);
    expect(readBuildBidAnswer(step, 4)).toEqual({ ok: true, quantity: 4 });
    expect(readBuildBidAnswer(step, 5)).toEqual({
      ok: false,
      error: 'A custom bid needs to be performed.',
    });
  });

  test('reads yes and no', () => {
    const step = ready(thermostat, picks[2]);
    expect(readBuildBidAnswer(step, 'yes').quantity).toBe(1);
    expect(readBuildBidAnswer(step, 'No').quantity).toBe(0);
    expect(readBuildBidAnswer(step, true).quantity).toBe(1);
    expect(readBuildBidAnswer(step, 'maybe').error).toBe('Answer yes or no');
  });

  test('linked parts price as one unit', () => {
    const step = normalizeBuildBidStep(door).value;
    const linked = linkQuickPicks(step, [picks[0], picks[1]]);
    expect(linked.ok).toBe(true);
    expect(linked.value.quickPickIds).toEqual(['pick-door', 'pick-camera']);
    expect(linked.value.quickPickId).toBe('pick-door');
    expect(linkQuickPicks(step, [picks[0], { _id: 'bare', price: '' }]).error).toBe(
      'That quick pick has no price'
    );

    const answers = { doors: 2 };
    expect(runningTotal([linked.value], answers, picks).total).toBe(2 * (priceFromPaid(13) + priceFromPaid(90)));
    const result = buildBidResult({ steps: [linked.value], answers, picks });
    expect(result.lines).toEqual([
      { text: 'Door contacts on the egress doors.', quantity: 2 },
    ]);
    expect(result.total).toBe(2 * (priceFromPaid(13) + priceFromPaid(90)));
    expect(JSON.stringify(result.lines)).not.toContain('32.5');
    expect(JSON.stringify(result.lines)).not.toContain('180');
    expect(customerBuildBidTotal([linked.value], answers, picks).total).toBe(2 * (priceFromPaid(13) + priceFromPaid(90)));
    expect(JSON.stringify(customerBuildBidSteps([linked.value], picks))).not.toContain('"price"');
  });

  test('the customer list and total hide every part price', () => {
    const steps = [
      ready(door, picks[0]),
      ready(camera, picks[1]),
      { ...normalizeBuildBidStep(thermostat).value, quickPickId: 'bare' },
    ];
    const priced = [...picks, { _id: 'bare', price: null, paid: null, sku: 'NO-1' }];
    const published = customerBuildBidSteps(steps, priced);

    expect(published.map((step) => step.id)).toEqual(['cameras', 'doors']);
    expect(JSON.stringify(published)).not.toContain('32.5');
    expect(JSON.stringify(published)).not.toContain('DC-1');
    expect(JSON.stringify(published)).not.toContain('"price"');
    expect(published[0].line).toBeUndefined();
    expect(published[0].quickPickId).toBeUndefined();

    const quote = customerBuildBidTotal(steps, { doors: 2, cameras: 5 }, priced);
    expect(quote).toEqual({ total: 2 * priceFromPaid(13), error: 'A custom bid needs to be performed.' });
    expect(JSON.stringify(quote)).not.toContain('180');
    expect(JSON.stringify(quote)).not.toContain('"price"');
  });

  test('the running total uses the quick pick price and hides each line price', () => {
    const steps = [
      ready(door, picks[0]),
      ready(camera, picks[1]),
      ready(thermostat, picks[2]),
    ];
    const answers = { doors: 2, cameras: 4, thermostat: 1 };
    const total = runningTotal(steps, answers, picks);

    expect(total).toEqual({
      total: 2 * priceFromPaid(13) + 4 * priceFromPaid(90) + priceFromPaid(40),
    });
    expect(total.lines).toBeUndefined();
    expect(JSON.stringify(total)).not.toContain('"price"');
    expect(JSON.stringify(total)).not.toContain('13');
  });

  test('a zero answer and a missing quick pick add nothing', () => {
    const steps = [ready(door, picks[0]), normalizeBuildBidStep(camera).value];
    expect(runningTotal(steps, { doors: 0, cameras: 4 }, picks).total).toBe(0);
  });

  test('the result prints the written sentences, the company header, and one total', () => {
    const steps = [
      ready(door, picks[0]),
      ready(camera, picks[1]),
      ready(thermostat, picks[2]),
    ];
    const answers = { doors: 2, cameras: 0, thermostat: 'yes' };
    const result = buildBidResult({ steps, answers, picks });
    const company = normalizeBidTemplate();

    expect(result.logo).toBe('/logo.png');
    expect(result.companyNameLine1).toBe(company.companyNameLine1);
    expect(result.companyNameLine2).toBe(company.companyNameLine2);
    expect(result.companyNameLine3).toBe(company.companyNameLine3);
    expect(result.license).toBe(company.license);
    expect(result.phone).toBe(company.phone);
    expect(result.lines).toEqual([
      { text: 'Door contacts on the egress doors.', quantity: 2 },
      { text: 'Thermostat on the alarm schedule.', quantity: 1 },
    ]);
    expect(result.total).toBe(2 * priceFromPaid(13) + priceFromPaid(40));
    expect(result.bidAmountLabel).toBe(company.bidAmountLabel);
    expect(JSON.stringify(result.lines)).not.toContain('Door contact SKU');
    expect(JSON.stringify(result.lines)).not.toContain('DC-1');
    expect(JSON.stringify(result.lines)).not.toContain('32.5');
    expect(result.lines[0].price).toBeUndefined();
  });

  test('a count of zero still opens a package with one total and no line prices', () => {
    const steps = [ready(door, picks[0]), ready(camera, picks[1])];
    const offer = publicBuildBidOffer({ steps, answers: { doors: 0, cameras: 0 }, picks });
    const company = normalizeBidTemplate();

    expect(offer.lines).toEqual([]);
    expect(offer.total).toBe(0);
    expect(offer.bidAmountLabel).toBe(company.bidAmountLabel);
    expect(offer.includedHeading).toBe(company.includedHeading);
    expect(offer.includedItems).toEqual(company.includedItems);
    expect(offer.license).toBe(company.license);
    expect(JSON.stringify(offer)).not.toContain('"price"');
    expect(JSON.stringify(offer)).not.toContain('DC-1');
    expect(JSON.stringify(offer)).not.toContain('32.5');

    const kept = publicBuildBidOffer({ steps, answers: { doors: 2, cameras: 0 }, picks });
    expect(kept.lines).toEqual([{ text: 'Door contacts on the egress doors.', quantity: 2 }]);
    expect(kept.total).toBe(2 * priceFromPaid(13));
    expect(kept.lines[0].price).toBeUndefined();
  });

  test('the stored package is the copy the customer saw, without part prices', () => {
    const copy = customerPackageCopy({
      companyNameLine1: 'CHRISTIAN',
      companyNameLine2: 'SECURITY',
      companyNameLine3: 'SERVICES',
      license: 'Tennessee Alarm Systems Contractor License #: 2622',
      phone: '(931) 279-7879',
      bidAmountLabel: 'Bid Amount',
      includedHeading: "What's Included:",
      includedItems: ['- All equipment and materials', ''],
      lines: [
        { text: 'Door contacts on the egress doors.', quantity: 2, price: 16.9, sku: 'DC-9' },
        { text: '', quantity: 1 },
      ],
      total: 153.8,
    });

    expect(copy).toEqual({
      companyName: 'CHRISTIAN SECURITY SERVICES',
      license: 'Tennessee Alarm Systems Contractor License #: 2622',
      phone: '(931) 279-7879',
      bidAmountLabel: 'Bid Amount',
      includedHeading: "What's Included:",
      includedItems: ['- All equipment and materials'],
      lines: [{ text: 'Door contacts on the egress doors.', quantity: 2 }],
      total: 153.8,
    });
    expect(JSON.stringify(copy)).not.toContain('DC-9');
    expect(JSON.stringify(copy)).not.toContain('16.9');
    expect(customerPackageCopy(null)).toBeNull();
    expect(BUILD_BID_PRICE_DISCLAIMER).toBe('This price is only an estimate and is subject to change.');
  });

  test('a system with no priced quick picks sends the customer to Custom Request', () => {
    const burglar = ready(door, picks[0]);
    const cameraStep = ready(camera, picks[1]);
    const offered = [burglar, cameraStep];

    expect(stepsForBuildBidSelection([], offered)).toEqual({
      ok: false,
      error: 'Choose at least one.',
    });
    expect(stepsForBuildBidSelection(['access'], offered)).toEqual({ ok: false, redirect: '/bid' });
    expect(stepsForBuildBidSelection(['burglar', 'access'], offered)).toEqual({ ok: false, redirect: '/bid' });
    expect(stepsForBuildBidSelection(['burglar', 'cameras'], offered).ok).toBe(true);
    expect(stepsForBuildBidSelection(['burglar', 'cameras'], offered).steps.map((step) => step.id)).toEqual([
      'doors',
      'cameras',
    ]);
    expect(stepsForBuildBidSelection(['burglar'], offered).steps.map((step) => step.id)).toEqual(['doors']);
  });

  test('adds each part labor hours at the company rate', () => {
    const doorPick = { ...picks[0], laborHours: 0.5 };
    const step = ready(door, doorPick);
    expect(runningTotal([step], { doors: 2 }, [doorPick], 120).total).toBe(2 * (priceFromPaid(13) + 60));
    const costOnly = { ...picks[0], price: 10, paid: '', laborHours: 0 };
    expect(runningTotal([ready(door, costOnly)], { doors: 1 }, [costOnly], 120).total).toBe(priceFromPaid(10));
  });
});
