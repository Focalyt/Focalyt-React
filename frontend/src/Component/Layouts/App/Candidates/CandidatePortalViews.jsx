import React, { useId, useLayoutEffect, useRef } from 'react';
import { NavLink, UNSAFE_LocationContext, useLocation, useNavigate, useNavigationType } from 'react-router-dom';
import { ArrowLeft, BriefcaseBusiness, CalendarDays, FileCheck, GraduationCap, LayoutGrid, MapPin, UsersRound, Wallet, X } from 'lucide-react';
import { candidateDestinations, candidatePath } from './CandidatePortalNavigation';
import './CandidatePortalViews.css';

const destinations = new Map(candidateDestinations.map(([label, path]) => [path.toLowerCase(), label]));
const groups = [
  {
    title: 'Courses',
    icon: GraduationCap,
    description: 'Explore courses and manage your applications and enrolments.',
    tabs: [
      ['Explore', 'searchcourses', LayoutGrid],
      ['Applied', 'appliedCourses', FileCheck],
      ['Enrolled', 'enrolledCourses', GraduationCap],
      ['Pending Fees', 'pendingFee', Wallet],
    ],
    details: /^course\/|^reqdocs\/|^(new)?enrolledcourses\//,
  },
  {
    title: 'Jobs',
    icon: BriefcaseBusiness,
    description: 'Find job opportunities and track your applications and interviews.',
    tabs: [
      ['Explore', 'searchjob', LayoutGrid],
      ['Nearby', 'nearbyJobs', MapPin],
      ['Applied', 'appliedJobs', FileCheck],
      ['Offers', 'joboffer', BriefcaseBusiness],
      ['Interviews', 'registerInterviewsList', CalendarDays],
      ['Interested Companies', 'InterestedCompanies', UsersRound],
    ],
    details: /^(job|jobdocs)\//,
  },
  {
    title: 'Clubs',
    entry: 'club/discover',
    tabs: [['Explore', 'club/clubs'], ['Discover', 'club/discover']],
    details: /^club\/clubs\/[^/]+$/,
  },
  {
    title: 'Events',
    tabs: [['Explore', 'candidateevent'], ['Applied', 'appliedevents']],
  },
  {
    title: 'Assignments',
    tabs: [['Assignments', 'assignments']],
  },
];

const detailTitles = {
  course: 'Course details', job: 'Job details', club: 'Club details',
  reqdocs: 'Course documents', jobdocs: 'Job documents',
  enrolledcourses: 'Enrolled course', newenrolledcourses: 'Enrolled course',
};
const extraPages = {
  resume: 'Résumé', requestloan: 'Loan application', newenrolledcourses: 'Enrolled courses',
};

export function candidateSectionFor(pathname) {
  const path = pathname.replace(/\/$/, '').toLowerCase();
  if (!path.startsWith('/candidate/')) return null;
  const page = path.slice('/candidate/'.length);
  if (page === 'dashboard') return null;
  const detailGroup = groups.find(group => group.details?.test(page));
  if (detailGroup) {
    return { group: detailGroup, detail: true, title: detailTitles[page.split('/')[0]] };
  }
  const group = groups.find(({ tabs }) => tabs.some(([, to]) => to.toLowerCase() === page));
  if (group) return { group, title: group.title };
  if (page.startsWith('club/')) return { group: groups[2], title: 'Clubs' };
  const title = destinations.get(page) || extraPages[page];
  return title ? { title } : null;
}

export function useDashboardSectionRoute() {
  const location = useLocation();
  const action = useNavigationType();
  const navigate = useNavigate();
  const previous = useRef(null);
  const entries = useRef(new Map());
  const lastTabs = useRef(new Map());
  const isHome = /^\/candidate\/dashboard\/?$/i.test(location.pathname);
  const config = candidateSectionFor(location.pathname);
  const standalone = Boolean(config?.group?.icon && !config.detail);
  const last = previous.current;
  let entry = entries.current.get(location.key);

  const openFromPage = action === 'PUSH' && (last?.isHome || (last?.standalone && config?.detail));
  if (!entry && config && ((last?.entry && action !== 'POP') || openFromPage)) {
    const replacedEntry = action === 'REPLACE' ? last.entry : null;
    entry = {
      depth: last.isHome ? 1 : last.entry?.depth && last.entry.depth + (replacedEntry ? 0 : 1),
      backgroundKey: config.detail && ((last.entry || last.standalone) && !last.config?.detail
        ? last.location.key
        : last.entry?.backgroundKey),
      parent: replacedEntry ? replacedEntry.parent : (last.entry || last.standalone) && {
        config: last.config,
        pathname: last.location.pathname,
      },
    };
  }

  useLayoutEffect(() => {
    const fresh = entry && !entries.current.has(location.key);
    if (fresh) {
      entries.current.set(location.key, entry);
    }
    previous.current = { location, isHome, entry, config, standalone };
    if ((!entry && !standalone) || !config?.group || config.detail) return;

    const { group } = config;
    const currentTab = group.tabs.find(([, to]) => candidatePath(to).toLowerCase() === location.pathname.replace(/\/$/, '').toLowerCase());
    if (!currentTab) return;
    const groupEntry = group.entry || group.tabs[0][1];
    const savedTab = lastTabs.current.get(group) || group.tabs[0][1];
    if (fresh && last?.isHome && !location.search && !location.hash && currentTab[1] === groupEntry && savedTab !== groupEntry) {
      navigate(candidatePath(savedTab), { replace: true });
    } else {
      lastTabs.current.set(group, currentTab[1]);
    }
  }, [config, entry, isHome, last, location, navigate, standalone]);

  return { location, isHome, section: config && (entry || standalone) ? { ...config, ...entry } : null };
}

export function CandidateWorkspaceViews({ section, location, isHome, navigate, dashboard, children }) {
  const navigationType = useNavigationType();
  const tabs = useRef(new Map());
  const fullPage = Boolean(section && !section.detail);
  const currentTab = fullPage ? { section, location, navigationType, children } : null;
  const tab = currentTab || tabs.current.get(section?.backgroundKey);

  useLayoutEffect(() => {
    if (fullPage) tabs.current.set(location.key, { section, location, navigationType, children });
  }, [fullPage, section, location, navigationType, children]);

  return (
    <>
      {(isHome || (section?.detail && !section.backgroundKey)) && dashboard}
      {!isHome && !section && children}
      {tab && (
        // Preserve the list URL and filters while the drawer displays its detail URL.
        <UNSAFE_LocationContext.Provider value={{ location: tab.location, navigationType: tab.navigationType }}>
          <DashboardSection section={tab.section} location={tab.location} navigate={navigate}>
            {tab.children}
          </DashboardSection>
        </UNSAFE_LocationContext.Provider>
      )}
      <DashboardSection section={fullPage ? null : section} location={location} navigate={navigate}>
        {section && !fullPage && children}
      </DashboardSection>
    </>
  );
}

export function CandidateDialog({ title, open, onClose, children, footer, back, variant = 'compact' }) {
  const titleId = useId();
  const panel = useRef(null);
  const closeButton = useRef(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useLayoutEffect(() => {
    const element = panel.current;
    if (!open) {
      element.setAttribute('inert', '');
      return;
    }
    element.removeAttribute('inert');
    const trigger = document.activeElement;
    closeButton.current.focus({ preventScroll: true });

    const handleKey = (event) => {
      // Existing Bootstrap, club and media dialogs handle their own keyboard events.
      const dialogs = Array.from(document.querySelectorAll('.modal.show, .fc-modal-backdrop, .fancybox__container, .is-open > [data-candidate-dialog], .razorpay-container'));
      const activeDialog = dialogs.filter(dialog => getComputedStyle(dialog).visibility === 'visible' && dialog.getClientRects().length && !dialog.closest('[inert]')).pop();
      if (event.defaultPrevented || (activeDialog && activeDialog !== element)) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        onCloseRef.current();
      }
      if (event.key !== 'Tab') return;
      const focusable = Array.from(element.querySelectorAll('a[href], button, input, select, textarea, summary, [tabindex]'))
        .filter(node => node.tabIndex >= 0 && !node.matches(':disabled') && node.getClientRects().length);
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const current = document.activeElement;
      if (first && (!element.contains(current) || (event.shiftKey ? current === first : current === last))) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
      }
    };

    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('keydown', handleKey);
      requestAnimationFrame(() => {
        const target = trigger?.getClientRects().length ? trigger : document.querySelector('.candidate-header .menu-toggle');
        target?.focus?.({ preventScroll: true });
      });
    };
  }, [open]);

  return (
    <div className={`candidate-dialog-layer candidate-dialog-layer--${variant} ${open ? 'is-open' : ''}`} aria-hidden={!open || undefined}>
      <div className="candidate-dialog-backdrop" onClick={onClose} aria-hidden="true" />
      <section ref={panel} className={`candidate-dialog candidate-dialog--${variant}`} data-candidate-dialog={variant}
        role="dialog" aria-modal={open || undefined} aria-labelledby={titleId}>
        <header className="candidate-dialog-header">
          {back}
          <h2 id={titleId}>{title}</h2>
          <button ref={closeButton} className="candidate-dialog-icon-button" type="button" onClick={onClose} aria-label="Close dialog"><X size={20} /></button>
        </header>
        <div className="candidate-dialog-scroll">
          <div className="candidate-dialog-content">{children}</div>
        </div>
        {footer && <footer className="candidate-dialog-footer">{footer}</footer>}
      </section>
    </div>
  );
}

export function DashboardSection({ section, location, navigate, children }) {
  const headingId = useId();
  const region = useRef(null);
  const heading = useRef(null);
  const dashboardPosition = useRef(null);
  const previousView = useRef(null);
  const open = Boolean(section);
  const detail = Boolean(section?.detail);

  useLayoutEffect(() => {
    if (!open) {
      const previous = dashboardPosition.current;
      dashboardPosition.current = null;
      if (previous) {
        if (window.scrollY !== previous.top) window.scrollTo(0, previous.top);
        previous.trigger?.focus({ preventScroll: true });
      }
      return;
    }
    dashboardPosition.current ||= { top: window.scrollY, trigger: document.activeElement };
  }, [open]);

  useLayoutEffect(() => {
    const previous = previousView.current;
    previousView.current = open ? { pathname: location.pathname, detail } : null;
    if (!open) return;
    if (detail) {
      if (previous && !previous.detail) previousView.current.returnTo = { pathname: previous.pathname, top: window.scrollY };
      else if (previous?.returnTo) previousView.current.returnTo = previous.returnTo;
      return;
    }
    if (previous?.returnTo?.pathname === location.pathname) {
      if (window.scrollY !== previous.returnTo.top) window.scrollTo(0, previous.returnTo.top);
    } else {
      region.current.scrollIntoView?.({ block: 'start' });
    }
    heading.current.focus({ preventScroll: true });
  }, [open, detail, location.pathname]);

  if (!section) return null;

  const { title, group, depth, parent } = section;
  if (detail) {
    const close = () => navigate(-1);
    const back = (
      <button className="candidate-dialog-icon-button" type="button" aria-label={`Back to ${parent?.config?.title || 'Dashboard'}`} onClick={close}>
        <ArrowLeft size={20} aria-hidden="true" />
      </button>
    );
    return (
      <CandidateDialog key={location.pathname.toLowerCase()} open title={title} variant="drawer" onClose={close} back={back}>
        {children}
      </CandidateDialog>
    );
  }

  const Icon = group?.icon;
  return (
    <section className={`candidate-dashboard-section${Icon ? ' candidate-dashboard-section--catalog' : ''}`} ref={region} aria-labelledby={headingId}>
      <div className="candidate-section-navigation">
        <header className="candidate-dashboard-section-header">
          {Icon && <span className="candidate-section-icon"><Icon size={25} aria-hidden="true" /></span>}
          <div className="candidate-section-heading-copy">
            <h2 id={headingId} ref={heading} tabIndex={-1}>{title}</h2>
            {group?.description && <p>{group.description}</p>}
          </div>
          <button className="candidate-explore-button" type="button"
            onClick={() => navigate(depth ? -depth : candidatePath('dashboard'))}>
            {Icon && <ArrowLeft size={17} aria-hidden="true" />}Back to Dashboard
          </button>
        </header>
        {group?.tabs.length > 1 && group.title !== 'Clubs' && (
          <nav className="candidate-dialog-tabs" aria-label={group.title}>
            {group.tabs.map(([label, to, TabIcon]) => (
              <NavLink end key={to} to={candidatePath(to)}>
                {TabIcon && <TabIcon size={17} aria-hidden="true" />}{label}
              </NavLink>
            ))}
          </nav>
        )}
      </div>
      <div className="candidate-dashboard-section-content">
        <div key={location.pathname.toLowerCase()}>{children}</div>
      </div>
    </section>
  );
}
