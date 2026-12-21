import { render, screen } from '@testing-library/react';

import { MemoryRouter } from 'react-router-dom';

import MarketingHome from '../MarketingHome';

import { COMPANY_PHONE_TEL } from '../../constants/companyContact';



describe('MarketingHome', () => {

  test('renders a short phone-first landing with public nav and primary CTAs', () => {

    render(

      <MemoryRouter>

        <MarketingHome />

      </MemoryRouter>

    );



    expect(screen.getByTestId('public-nav')).toBeInTheDocument();

    expect(
      screen.getByRole('heading', {
        name: /licensed alarm and security installation in middle tennessee/i,
      })
    ).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: /security you can trust/i })).not.toBeInTheDocument();
    expect(screen.getByText(/homes, churches, offices, and shops/i)).toBeInTheDocument();
    expect(screen.getByText(/54 Purcell Road/i)).toBeInTheDocument();
    expect(screen.getByText(/Leoma, TN 38468/i)).toBeInTheDocument();



    const customRequestLinks = screen.getAllByRole('link', { name: /^custom request$/i });

    expect(customRequestLinks.length).toBeGreaterThanOrEqual(2);
    expect(customRequestLinks.every((el) => el.getAttribute('href') === '/bid')).toBe(true);
    const buildBidLinks = screen.getAllByRole('link', { name: /^build a bid$/i });
    expect(buildBidLinks.length).toBeGreaterThanOrEqual(2);
    expect(buildBidLinks.every((el) => el.getAttribute('href') === '/build-a-bid')).toBe(true);
    expect(screen.queryByRole('link', { name: /request a bid/i })).not.toBeInTheDocument();



    expect(screen.getAllByRole('link', { name: /^sign in$/i }).length).toBeGreaterThan(0);

    const callLinks = screen.getAllByRole('link', { name: /call/i });

    expect(callLinks.some((el) => el.getAttribute('href') === COMPANY_PHONE_TEL)).toBe(

      true

    );

    expect(screen.getAllByText(/2622 Alarm Contracting Company/i).length).toBeGreaterThan(0);

    expect(screen.getAllByText('Burglar alarms').length).toBeGreaterThan(0);
    const heroServices = screen.getByRole('list', { name: 'Services' });
    expect(heroServices).toHaveTextContent('Networking');
    expect(heroServices).toHaveTextContent('Structured wiring');
    expect(heroServices).toHaveTextContent('Home automation');
    expect(heroServices).toHaveTextContent('Access control');
    expect(heroServices.querySelector('a[href="/services/burglar-alarms"]')).toBeTruthy();
    expect(heroServices.querySelector('a[href="/services/networking"]')).toBeTruthy();
    expect(heroServices.querySelector('a[href="/services/home-automation"]')).toBeTruthy();
    expect(heroServices.querySelector('a[href="/services/church-security"]')).toBeTruthy();
    expect(screen.getByTestId('marketing-services').querySelector('a[href="/services/church-security"]')).toBeTruthy();
    expect(screen.getByTestId('marketing-services').querySelector('a[href="/services/burglar-alarms"]')).toHaveClass(
      'border-emerald-200',
      'shadow-md'
    );

    expect(screen.getAllByText('Fire alarms').length).toBeGreaterThan(0);

    expect(screen.getAllByText('CCTV & monitoring').length).toBeGreaterThan(0);

  });



  test('uses a two-column hero on desktop with a large logo', () => {

    render(

      <MemoryRouter>

        <MarketingHome />

      </MemoryRouter>

    );



    expect(screen.getByTestId('marketing-hero')).toHaveClass('md:grid-cols-2');

    const desktopLogo = screen.getByTestId('desktop-hero-logo');

    expect(desktopLogo).toHaveClass('hidden');

    expect(desktopLogo).toHaveClass('md:block');

  });



  test('highlights each install line, including networking, wiring, and automation', () => {

    render(

      <MemoryRouter>

        <MarketingHome />

      </MemoryRouter>

    );



    expect(screen.getByTestId('marketing-services')).toBeInTheDocument();

    expect(

      screen.getByRole('heading', { name: /complete security for homes & businesses/i })

    ).toBeInTheDocument();

    expect(
      screen.getByRole('heading', { name: /^access control$/i })
    ).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /^networking$/i })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /^structured wiring$/i })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /^home automation$/i })).toBeInTheDocument();

  });



  test('centers page content from md breakpoint up while hero copy stays left on phone', () => {
    render(
      <MemoryRouter>
        <MarketingHome />
      </MemoryRouter>
    );

    const heroCopy = screen.getByTestId('marketing-hero-copy');
    expect(heroCopy).toHaveClass('text-left');
    expect(heroCopy).toHaveClass('md:text-center');

    expect(screen.getByTestId('marketing-page')).toHaveClass('w-full');
  });

  test('includes trust signals and a closing call-to-action band', () => {

    render(

      <MemoryRouter>

        <MarketingHome />

      </MemoryRouter>

    );



    expect(screen.getByTestId('marketing-trust')).toBeInTheDocument();

    expect(screen.getByTestId('marketing-cta-band')).toBeInTheDocument();

    expect(screen.getAllByText(/licensed alarm contracting/i).length).toBeGreaterThan(0);

  });

});



