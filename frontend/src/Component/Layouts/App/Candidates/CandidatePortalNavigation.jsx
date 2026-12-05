import React from 'react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import {
  ArrowRight, Bell, BriefcaseBusiness, CalendarDays, ChevronDown, ClipboardList, FileText,
  Gift, GraduationCap, House, LayoutDashboard, PlayCircle, Share2, Trophy, UserRound, UsersRound,
  Wallet, X,
} from 'lucide-react';

const mainLinks = [
  ['Dashboard', 'dashboard', LayoutDashboard],
  ['Courses', 'searchcourses', GraduationCap, [
    ['Applied Courses', 'appliedCourses'], ['Enrolled Courses', 'enrolledCourses'], ['Pending Fees', 'pendingFee'],
  ]],
  ['Jobs', 'searchjob', BriefcaseBusiness, [
    ['Nearby Jobs', 'nearbyJobs'], ['Job Offers', 'joboffer'], ['Applied Jobs', 'appliedJobs'],
    ['Interviews', 'registerInterviewsList'], ['Interested Companies', 'InterestedCompanies'],
  ]],
  ['Clubs', 'club/discover', UsersRound],
  ['Events', 'candidateevent', CalendarDays, [['Applied Events', 'appliedevents']]],
  ['Assignments', 'assignments', ClipboardList],
];

const accountLinks = [
  ['My Profile', 'myprofile', UserRound],
  ['My Documents', 'document', FileText],
  ['My Earnings', 'myEarnings', Wallet, [['Cashback', 'cashback'], ['My Coins', 'Coins']]],
  ['Achievements', 'myAchievement', Trophy],
  ['Refer & Earn', 'referral', Gift],
  ['Watch Videos', 'watchVideos', PlayCircle],
  ['Share Profile', 'shareCV', Share2],
  ['Notifications', 'notifications', Bell],
];

export const candidatePath = (path) => '/candidate/' + path;
export const candidateDestinations = [...mainLinks, ...accountLinks].flatMap(([label, path, , sublinks = []]) => [
  [label, path], ...sublinks,
]);

export function CandidateBrand({ className = '', iconOnly = false, onClick }) {
  const logo = iconOnly
    ? { src: '/Assets/logo/logo.png', width: 500, height: 500 }
    : { src: '/Assets/images/logo/logo.png', width: 224, height: 99 };

  return (
    <Link to={candidatePath('dashboard')} className={`candidate-brand ${iconOnly ? 'candidate-brand--icon' : ''} ${className}`} onClick={onClick}
      aria-label="Focalyt dashboard">
      <img {...logo} alt="" />
    </Link>
  );
}

function MenuGroup({ title, links, onNavigate }) {
  const { pathname } = useLocation();
  const currentPath = pathname.replace(/\/$/, '').toLowerCase();
  const isCurrent = path => currentPath === candidatePath(path).toLowerCase();
  const isCurrentSection = path =>
    (path === 'searchcourses' && /^\/candidate\/(course|reqdocs|enrolledcourses|newenrolledcourses)(\/|$)/.test(currentPath)) ||
    (path === 'searchjob' && /^\/candidate\/(job|jobdocs)(\/|$)/.test(currentPath)) ||
    (path === 'club/discover' && currentPath.startsWith('/candidate/club/'));
  return (
    <div className="candidate-menu-group">
      <p>{title}</p>
      {links.map(([label, path, Icon, sublinks]) => (
        <div key={path} className="candidate-menu-item">
          <NavLink to={candidatePath(path)} onClick={onNavigate} title={label} aria-label={label}
            className={({ isActive }) => isActive || isCurrentSection(path) || sublinks?.some(([, to]) => isCurrent(to)) ? 'active' : undefined}>
            <Icon size={18} aria-hidden="true" /><span>{label}</span>
          </NavLink>
          {sublinks && (
            <details className="candidate-menu-details">
              <summary aria-label={label + ' options'}><ChevronDown size={15} aria-hidden="true" /></summary>
              <div className="candidate-menu-sublinks">
                {sublinks.map(([name, subpath]) => (
                  <NavLink key={subpath} to={candidatePath(subpath)} onClick={onNavigate}>{name}</NavLink>
                ))}
              </div>
            </details>
          )}
        </div>
      ))}
    </div>
  );
}

export function CandidatePortalNavigation({ open, isMobile, name, onClose }) {
  const closeButton = React.useRef(null);
  React.useEffect(() => {
    if (open && isMobile) closeButton.current?.focus({ preventScroll: true });
  }, [open, isMobile]);
  return (
    <nav id="candidate-navigation" className={'candidate-navigation ' + (open ? 'expanded' : 'collapsed')} aria-label="Candidate navigation">
      <div className="candidate-menu-brand">
        <CandidateBrand onClick={onClose} />
        {isMobile && (
          <button ref={closeButton} type="button" className="candidate-menu-close" onClick={onClose} aria-label="Close navigation"><X size={20} /></button>
        )}
      </div>
      {isMobile && (
        <div className="candidate-menu-person">
          <span className="candidate-menu-initial">{name?.trim().charAt(0).toUpperCase() || <UserRound size={18} />}</span>
          <div><strong>{name || 'Candidate'}</strong>{name && <small>Candidate</small>}</div>
        </div>
      )}
      <div className="candidate-menu-scroll">
        <MenuGroup title="Main menu" links={mainLinks} onNavigate={onClose} />
        <MenuGroup title="My account" links={accountLinks} onNavigate={onClose} />
      </div>
      <Link className="candidate-menu-referral" to={candidatePath('referral')} onClick={onClose}>
        <Gift size={21} aria-hidden="true" /><strong>Refer a friend<br />Earn coins</strong><ArrowRight size={15} aria-hidden="true" />
      </Link>
    </nav>
  );
}

const bottomLinks = [
  ['Home', 'dashboard', House],
  ['Courses', 'searchcourses', GraduationCap],
  ['Jobs', 'searchjob', BriefcaseBusiness],
  ['Clubs', 'club/discover', UsersRound],
  ['Profile', 'myprofile', UserRound],
];

export function CandidateBottomNavigation() {
  return (
    <nav className="candidate-bottom-navigation" aria-label="Candidate shortcuts">
      {bottomLinks.map(([label, path, Icon]) => (
        <NavLink to={candidatePath(path)} key={path}><Icon size={20} aria-hidden="true" />{label}</NavLink>
      ))}
    </nav>
  );
}
