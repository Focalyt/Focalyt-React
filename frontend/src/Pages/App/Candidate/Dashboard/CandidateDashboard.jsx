import React, { useRef } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight, BookOpen, BriefcaseBusiness, CalendarDays, Check, ChevronLeft, ChevronRight,
  Circle, CircleCheck, Coins, GraduationCap, Play, Target, Trophy, UsersRound, Wallet,
} from 'lucide-react';
import { getCandidateProfileStrength } from '../../../../utils/getCandidateProfileStrength';
import { resolveMediaUrl } from '../../../../utils/resolveMediaUrl';
import { useCandidateDashboardData } from './useCandidateDashboardData';

const marketingArtwork = '/Assets/course-marketing.jpg';
const aiArtwork = '/Assets/course-ai.jpg';
const webArtwork = '/Assets/course-web.jpg';
const welcomeArtwork = '/Assets/candidate-welcome.jpg';

const shortcuts = [
  ['Courses', 'Build new skills', '/candidate/searchcourses', GraduationCap, 'purple'],
  ['Jobs', 'Find opportunities', '/candidate/searchjob', BriefcaseBusiness, 'green'],
  ['Clubs', 'Join communities', '/candidate/club/discover', UsersRound, 'magenta'],
  ['Events', 'Participate & grow', '/candidate/candidateevent', CalendarDays, 'orange'],
];

const courseArtwork = [
  [/digital marketing/i, marketingArtwork, 'orange'],
  [/\bai\b|artificial intelligence/i, aiArtwork, 'purple'],
  [/web development/i, webArtwork, 'purple'],
];
const countFormatter = new Intl.NumberFormat('en-IN');
const eventDay = new Intl.DateTimeFormat('en-IN', { day: '2-digit' });
const eventMonth = new Intl.DateTimeFormat('en-IN', { month: 'short' });
const eventTime = new Intl.DateTimeFormat('en-IN', { hour: 'numeric', minute: '2-digit' });

function SectionHeading({ title, to, Icon, action }) {
  return (
    <div className="candidate-section-heading">
      <h2>{Icon && <Icon size={19} aria-hidden="true" />}{title}</h2>
      {action || (to && <Link to={to} aria-label={'View all ' + title.toLowerCase()}>View all <ArrowRight size={13} aria-hidden="true" /></Link>)}
    </div>
  );
}

function ListStatus({ rows, empty }) {
  const message = rows === undefined ? 'Loading…' : rows === null ? 'Currently unavailable.' : empty;
  return <p className="candidate-list-status">{message}</p>;
}

function CourseArtwork({ course }) {
  const [, artwork, tone = 'purple'] = courseArtwork.find(([pattern]) => pattern.test(course.name || '')) || [];
  const thumbnail = resolveMediaUrl(undefined, course.thumbnail);
  return (
    <div className={'candidate-course-artwork candidate-tone-' + tone}>
      <GraduationCap size={37} aria-hidden="true" />
      {artwork && <img className="candidate-course-illustration" src={artwork} alt="" loading="lazy" />}
      {thumbnail && <img className="candidate-course-thumbnail" src={thumbnail} alt="" loading="lazy"
        onError={(event) => { event.currentTarget.hidden = true; }} />}
    </div>
  );
}

function CourseShelf({ enrolled, catalog }) {
  const shelf = useRef(null);
  const learning = Boolean(enrolled?.length);
  const source = learning ? enrolled : catalog;
  const courses = (source || []).map(record => {
    if (!learning) return { course: record, path: '/candidate/course/' + record._id };
    const course = record._course;
    const preview = catalog?.find(item => item._id === course?._id);
    return { course: { ...preview, ...course }, path: '/candidate/enrolledCourses/' + course?._id, batch: record.batch?.name };
  }).filter(({ course }) => course?._id).slice(0, 8);

  const scroll = (direction) => {
    const element = shelf.current;
    element?.scrollBy({ left: direction * (element.firstElementChild?.offsetWidth + 12 || element.clientWidth) });
  };

  return (
    <section className="candidate-course-section">
      <SectionHeading title={learning ? 'Continue Learning' : 'Explore Courses'} to={learning ? '/candidate/enrolledCourses' : '/candidate/searchcourses'} />
      {courses.length ? (
        <div className="candidate-course-carousel">
          {courses.length > 3 && <button type="button" className="candidate-course-prev" onClick={() => scroll(-1)} aria-label="Previous courses"><ChevronLeft size={18} /></button>}
          <div className="candidate-course-shelf" ref={shelf}>
            {courses.map(({ course, path, batch }, index) => (
              <Link className="candidate-course-preview candidate-dashboard-card" to={path} key={course._id + '-' + index}>
                <CourseArtwork course={course} />
                <div>
                  <span><strong>{course.name || 'Course'}</strong><small>{batch || course.sectors?.[0]?.name || 'View course details'}</small></span>
                  <span className="candidate-course-play"><Play size={12} aria-hidden="true" /></span>
                </div>
              </Link>
            ))}
          </div>
          {courses.length > 3 && <button type="button" className="candidate-course-next" onClick={() => scroll(1)} aria-label="Next courses"><ChevronRight size={18} /></button>}
        </div>
      ) : <ListStatus rows={source} empty="No courses available right now." />}
    </section>
  );
}

function OpportunityList({ title, to, rows, empty, Icon, tone, action, listId, expanded, children }) {
  return (
    <section className="candidate-dashboard-card candidate-opportunity-list">
      <SectionHeading title={title} to={to} action={action} />
      <div id={listId} className={expanded ? 'candidate-opportunity-scroll' : undefined}
        role={expanded ? 'region' : undefined} aria-label={expanded ? title : undefined} tabIndex={expanded ? 0 : undefined}>
        {rows?.length ? rows.map(({ id, name, description, path }) => (
          <Link key={id} to={path} className="candidate-opportunity">
            <span className={'candidate-dashboard-icon candidate-tone-' + tone}><Icon size={19} aria-hidden="true" /></span>
            <span className="candidate-opportunity-text"><strong>{name}</strong>{description && <small>{description}</small>}</span>
            <ChevronRight size={16} aria-hidden="true" />
          </Link>
        )) : <ListStatus rows={rows} empty={empty} />}
        {children}
      </div>
    </section>
  );
}

function UpcomingEvents({ events }) {
  const eventList = events?.map(event => ({
    event, start: new Date(event.timing?.from), end: new Date(event.timing?.to),
  })).filter(({ start, end }) => Number.isFinite(start.getTime()) && (Number.isFinite(end.getTime()) ? end : start) >= Date.now())
    .sort((a, b) => a.start - b.start).slice(0, 2);
  return (
    <section className="candidate-dashboard-card candidate-upcoming-events">
      <SectionHeading title="Upcoming Events" Icon={CalendarDays} to="/candidate/candidateevent" />
      {eventList?.length ? eventList.map(({ event, start, end }) => (
        <Link key={event._id} className="candidate-opportunity" to={`/candidate/candidateevent?event=${encodeURIComponent(event._id)}`}>
          <span className="candidate-event-date"><small>{eventMonth.format(start)}</small><strong>{eventDay.format(start)}</strong></span>
          <span className="candidate-opportunity-text">
            <strong>{event.eventTitle || 'Event'}</strong>
            <small>{eventTime.format(start)}{Number.isFinite(end.getTime()) && ' – ' + eventTime.format(end)}</small>
          </span>
        </Link>
      )) : <ListStatus rows={events} empty="No upcoming events." />}
    </section>
  );
}

function CandidateDashboard({ candidateName, candidateProfile, userCredit, refreshVersion }) {
  const [showAllJobs, setShowAllJobs] = React.useState(false);
  const jobListId = React.useId();
  const { enrolled, courses, jobs, clubs, events, hasMoreJobs, jobsError, retryMoreJobs } =
    useCandidateDashboardData(refreshVersion, showAllJobs);
  const strength = candidateProfile ? getCandidateProfileStrength(candidateProfile) : null;
  const appliedCourses = candidateProfile?.appliedCourses?.length;
  const appliedJobs = candidateProfile?.appliedJobs?.length;
  const stats = [
    ['Applied Courses', appliedCourses, 'View applications', '/candidate/appliedCourses', BookOpen, 'purple'],
    ['Applied Jobs', appliedJobs, 'View applications', '/candidate/appliedJobs', BriefcaseBusiness, 'red'],
    ['My Coins', userCredit, 'View coins', '/candidate/Coins', Coins, 'orange'],
    ['My Earnings', null, 'View details', '/candidate/myEarnings', Wallet, 'purple'],
  ];
  const jobRows = Array.isArray(jobs) ? jobs.filter(job => job?._id).slice(0, showAllJobs ? undefined : 2).map(job => ({
    id: job._id, name: job.title || 'Job opening', path: '/candidate/job/' + job._id,
    description: [job.displayCompanyName || job._company?.name || job._company?.[0]?.name,
      job.city?.name || job.city?.[0]?.name || (typeof job.city === 'string' && job.city)].filter(Boolean).join(' · '),
  })) : jobs;
  const clubRows = Array.isArray(clubs) ? clubs.filter(club => club?._id).slice(0, 2).map(club => ({
    id: club._id, name: club.name || 'Club', description: club.tagline || club.clubType,
    path: '/candidate/club/clubs/' + club._id,
  })) : clubs;
  const goals = [
    ['Start a course', Boolean(enrolled?.length), '/candidate/enrolledCourses'],
    ['Apply to 5 jobs', appliedJobs >= 5, '/candidate/searchjob', appliedJobs == null ? null : Math.min(appliedJobs, 5) + ' / 5'],
    ['Explore clubs', false, '/candidate/club/discover'],
  ];

  return (
    <div className="candidate-dashboard">
      <div className="candidate-dashboard-primary">
        <section className="candidate-welcome" aria-labelledby="candidate-welcome-title">
          <img className="candidate-welcome-art" src={welcomeArtwork} alt="" />
          <div className="candidate-welcome-copy">
            <h1 id="candidate-welcome-title">Welcome back{candidateName ? ', ' + candidateName.trim().split(/\s+/)[0] : ''}! <span aria-hidden="true">👋</span></h1>
            <p>Explore. Learn. Connect. Grow.</p>
            <div className="candidate-welcome-links">
              {[['Learn new skills', shortcuts[0][2]], ['Find opportunities', shortcuts[1][2]], ['Join clubs', shortcuts[2][2]]].map(([name, path]) => (
                <Link to={path} key={path}><Check size={13} aria-hidden="true" />{name}</Link>
              ))}
            </div>
            <Link className="candidate-dashboard-button" to="/candidate/searchcourses">Explore Now <ArrowRight size={15} aria-hidden="true" /></Link>
          </div>
        </section>

        <nav className="candidate-shortcuts" aria-label="Explore opportunities">
          {shortcuts.map(([title, description, path, Icon, tone]) => (
            <Link className={'candidate-shortcut candidate-tone-' + tone} key={path} to={path}>
              <Icon size={25} aria-hidden="true" />
              <span><strong>{title}</strong><small>{description}</small></span>
              <ArrowRight className="candidate-shortcut-arrow" size={16} aria-hidden="true" />
            </Link>
          ))}
        </nav>

        <div className="candidate-stats" aria-label="Candidate summary">
          {stats.map(([name, value, action, path, Icon, tone]) => (
            <Link className={'candidate-dashboard-card candidate-stat candidate-tone-' + tone} to={path} key={path}>
              <span className="candidate-dashboard-icon"><Icon size={21} aria-hidden="true" /></span>
              <span className="candidate-stat-info">
                <span>{name}</span>
                {Number.isFinite(value) && <strong>{countFormatter.format(value)}</strong>}
                <span className="candidate-stat-action">{action} <ArrowRight size={12} aria-hidden="true" /></span>
              </span>
            </Link>
          ))}
        </div>

        <CourseShelf enrolled={enrolled} catalog={courses} />
        <div className={'candidate-opportunity-grid' + (showAllJobs ? ' candidate-opportunity-grid--expanded' : '')}>
          <OpportunityList title="Latest Job Opportunities" rows={jobRows}
            empty="No job opportunities right now." Icon={BriefcaseBusiness} tone="purple" expanded={showAllJobs} listId={jobListId}
            action={<button type="button" className="candidate-opportunity-toggle" aria-expanded={showAllJobs} aria-controls={jobListId}
              onClick={() => setShowAllJobs(expanded => !expanded)}>
              {showAllJobs ? 'Show less' : 'View all'}
              {showAllJobs ? <ChevronLeft size={13} aria-hidden="true" /> : <ArrowRight size={13} aria-hidden="true" />}
            </button>}>
            {showAllJobs && hasMoreJobs && (
              <div className="candidate-opportunity-progress">
                <span role="status">{jobsError ? 'More jobs couldn’t be loaded.' : 'Loading more jobs…'}</span>
                {jobsError && <button className="candidate-opportunity-toggle" type="button" onClick={retryMoreJobs}>Retry</button>}
              </div>
            )}
          </OpportunityList>
          <OpportunityList title="Explore Clubs" to="/candidate/club/discover" rows={clubRows}
            empty="No clubs available right now." Icon={UsersRound} tone="red" />
        </div>
      </div>

      <aside className="candidate-dashboard-secondary" aria-label="Candidate account and events">
        <section className="candidate-dashboard-card candidate-profile-card">
          {strength !== null && (
            <div className="candidate-profile-ring" style={{ '--candidate-strength': strength + '%' }}
              role="img" aria-label={'Profile strength ' + strength + '%'}><strong aria-hidden="true">{strength}%</strong></div>
          )}
          <div>
            <h2>Profile Strength</h2>
            <p>Complete your profile to get better opportunities.</p>
            <Link className="candidate-dashboard-button" to="/candidate/myprofile">Explore Profile <ArrowRight size={14} aria-hidden="true" /></Link>
          </div>
        </section>
        <section className="candidate-dashboard-card candidate-goals">
          <SectionHeading title="Your Goals" Icon={Target} />
          {goals.map(([title, done, path, progress]) => (
            <Link to={path} key={title} className="candidate-goal">
              {done ? <CircleCheck size={19} aria-label="Complete" /> : <Circle size={18} aria-hidden="true" />}
              <span>{title}</span>{progress && <strong>{progress}</strong>}
            </Link>
          ))}
        </section>
        <UpcomingEvents events={events} />

        <section className="candidate-dashboard-card candidate-rewards-card">
          <Trophy size={44} aria-hidden="true" />
          <h2>Earn Rewards &amp; Achievements</h2>
          <Link className="candidate-dashboard-button" to="/candidate/myAchievement">View Achievements <ArrowRight size={15} aria-hidden="true" /></Link>
        </section>
      </aside>
      <style>{dashboardStyles}</style>
    </div>
  );
}

const dashboardStyles = `
.candidate-dashboard {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(218px, 29%);
  gap: 16px;
  max-width: 1560px;
  margin: 0 auto;
  color: var(--candidate-ink);
}

.candidate-dashboard-primary,
.candidate-dashboard-secondary {
  display: flex;
  flex-direction: column;
  gap: 13px;
  min-width: 0;
}

.candidate-dashboard a {
  text-decoration: none;
}

.candidate-dashboard svg {
  flex-shrink: 0;
}

.candidate-welcome {
  position: relative;
  display: flex;
  align-items: center;
  isolation: isolate;
  min-height: clamp(182px, 16vw, 238px);
  padding: clamp(15px, 2vw, 30px);
  overflow: hidden;
  border-radius: 17px;
  background:
    radial-gradient(ellipse at 81% 152%, rgb(255 113 151 / 29%) 0 47%, transparent 47.4%),
    radial-gradient(ellipse at 78% -52%, rgb(255 118 153 / 19%) 0 48%, transparent 48.4%),
    linear-gradient(110deg, #29076e 0%, #670d77 37%, #c21052 72%, #ff3551 100%);
  color: #fff;
}

.candidate-welcome-art {
  position: absolute;
  inset: auto 0 0 auto;
  width: min(41%, 335px);
  height: 100%;
  object-fit: cover;
  object-position: right top;
  z-index: -1;
  mask-image: linear-gradient(to right, transparent, #000 32%, #000 95%, transparent),
    linear-gradient(to bottom, transparent, #000 7%);
  mask-composite: intersect;
}

.candidate-welcome::after {
  position: absolute;
  inset: 0 0 0 auto;
  z-index: -1;
  width: min(41%, 335px);
  background: radial-gradient(ellipse at top right, #fb284e, transparent 72%);
  mix-blend-mode: color;
  opacity: 0.65;
  pointer-events: none;
  content: '';
}

.candidate-welcome-copy {
  max-width: 73%;
  overflow-wrap: anywhere;
}

.candidate-welcome h1 {
  margin: 0 0 5px;
  color: inherit;
  font-size: clamp(1.45rem, 2.55vw, 2.3rem);
  font-weight: 750;
  line-height: 1.12;
}

.candidate-welcome p {
  margin: 0 0 9px;
  color: #fff;
  font-size: clamp(0.8rem, 1.2vw, 1rem);
}

.candidate-welcome-links {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
  margin-bottom: 12px;
}

.candidate-welcome-links a {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 7px;
  border-radius: 18px;
  color: #27234d;
  background: #fff;
  font-size: 0.69rem;
  font-weight: 650;
  white-space: nowrap;
}

.candidate-welcome-links svg {
  color: #078661;
}

.candidate-dashboard-button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  min-height: 33px;
  padding: 5px 12px;
  border-radius: 20px;
  background: #fff;
  color: var(--candidate-purple);
  font-size: 0.81rem;
  font-weight: 700;
  transition: box-shadow 160ms ease;
}

.candidate-dashboard-button:hover {
  box-shadow: 0 0 0 2px rgb(164 16 90 / 28%);
}

.candidate-welcome :is(a, button):focus-visible {
  outline-color: #fff;
}

.candidate-tone-green { --candidate-tone-bg: #e2f7e9; --candidate-tone-ink: #087940; }
.candidate-tone-purple { --candidate-tone-bg: var(--candidate-purple-tint); --candidate-tone-ink: #4b0a85; }
.candidate-tone-orange { --candidate-tone-bg: #fdf1e3; --candidate-tone-ink: #ae4800; }
.candidate-tone-magenta { --candidate-tone-bg: #fbe4f7; --candidate-tone-ink: #830b8e; }
.candidate-tone-red { --candidate-tone-bg: #fce8ee; --candidate-tone-ink: #b80134; }

.candidate-shortcuts,
.candidate-stats,
.candidate-opportunity-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 10px;
}

.candidate-shortcut {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  padding: 10px;
  border-radius: 12px;
  background: var(--candidate-tone-bg);
  color: var(--candidate-tone-ink);
  box-shadow: 0 4px 10px rgb(32 35 86 / 6%);
  transition: box-shadow 160ms ease;
}

.candidate-shortcut:hover {
  color: var(--candidate-tone-ink);
  box-shadow: inset 0 0 0 1px var(--candidate-tone-ink);
}

.candidate-shortcut strong,
.candidate-shortcut small {
  display: block;
  line-height: 1.28;
}

.candidate-shortcut strong {
  color: var(--candidate-ink);
  font-size: 0.9rem;
}

.candidate-shortcut small {
  color: var(--candidate-muted);
  font-size: 0.7rem;
}

.candidate-shortcut-arrow {
  margin-left: auto;
}

.candidate-dashboard-card {
  min-width: 0;
  padding: 12px;
  border: 1px solid var(--candidate-border);
  border-radius: var(--candidate-card-radius);
  background: #fff;
  box-shadow: var(--candidate-card-shadow);
  transition: border-color 160ms ease, color 160ms ease;
}

.candidate-dashboard-icon {
  display: grid;
  place-items: center;
  width: 35px;
  height: 35px;
  flex: none;
  border-radius: 10px;
  background: var(--candidate-tone-bg);
  color: var(--candidate-tone-ink);
}

.candidate-stat {
  display: flex;
  gap: 8px;
  align-items: flex-start;
  min-height: 85px;
  padding: 9px;
  color: var(--candidate-ink);
}

.candidate-stat:hover,
.candidate-course-preview:hover {
  border-color: #da99b6;
  color: var(--candidate-link);
}

.candidate-stat-info {
  display: flex;
  min-width: 0;
  min-height: 65px;
  flex-direction: column;
  align-items: flex-start;
  font-size: 0.78rem;
  font-weight: 600;
  line-height: 1.15;
}

.candidate-stat-info strong {
  margin-top: 4px;
  font-size: clamp(1.13rem, 1.7vw, 1.5rem);
  font-weight: 750;
}

.candidate-stat-action {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  margin-top: auto;
  padding-top: 5px;
  color: var(--candidate-link);
  font-size: 0.69rem;
}

.candidate-section-heading {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 6px;
  margin-bottom: 7px;
}

.candidate-section-heading h2,
.candidate-profile-card h2,
.candidate-rewards-card h2 {
  display: flex;
  align-items: center;
  gap: 6px;
  margin: 0;
  color: var(--candidate-ink);
  font-size: clamp(0.89rem, 1.32vw, 1.12rem);
  font-weight: 750;
  line-height: 1.18;
}

.candidate-section-heading h2 svg {
  color: var(--candidate-purple);
}

.candidate-section-heading > a,
.candidate-opportunity-toggle {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  color: var(--candidate-link);
  font-size: 0.7rem;
  font-weight: 700;
  white-space: nowrap;
}

.candidate-opportunity-toggle {
  padding: 4px 0;
  border: 0;
  background: transparent;
}

.candidate-section-heading > a:hover,
.candidate-opportunity-toggle:hover {
  text-decoration: underline;
}

.candidate-course-carousel {
  position: relative;
}

.candidate-course-shelf {
  display: grid;
  grid-auto-flow: column;
  grid-auto-columns: calc((100% - 24px) / 3);
  gap: 12px;
  overflow-x: auto;
  padding: 2px 2px 6px;
  scroll-snap-type: x mandatory;
  scroll-behavior: smooth;
  scrollbar-width: thin;
  scrollbar-color: #ba3a75 #f3eaf0;
}

@media (prefers-reduced-motion: reduce) {
  .candidate-dashboard :is(.candidate-dashboard-button, .candidate-shortcut, .candidate-dashboard-card) {
    transition: none;
  }

  .candidate-course-shelf {
    scroll-behavior: auto;
  }
}

.candidate-course-preview {
  overflow: hidden;
  padding: 0;
  scroll-snap-align: start;
  color: var(--candidate-ink);
}

.candidate-course-artwork {
  position: relative;
  display: grid;
  place-items: center;
  height: clamp(73px, 8.6vw, 145px);
  overflow: hidden;
  background: linear-gradient(135deg, var(--candidate-tone-bg), #f8edf6);
  color: var(--candidate-tone-ink);
}

.candidate-course-artwork img {
  position: absolute;
  inset: auto 0 0;
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.candidate-course-artwork .candidate-course-illustration {
  height: 147%;
  object-position: center bottom;
}

.candidate-course-preview > div:last-child {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 5px;
  padding: 8px;
}

.candidate-course-preview strong,
.candidate-course-preview small,
.candidate-opportunity-text strong,
.candidate-opportunity-text small {
  display: block;
  overflow-wrap: anywhere;
}

.candidate-course-preview strong,
.candidate-opportunity-text strong {
  font-size: 0.79rem;
  line-height: 1.25;
}

.candidate-course-preview small,
.candidate-opportunity-text small {
  margin-top: 2px;
  color: var(--candidate-muted);
  font-size: 0.7rem;
  line-height: 1.25;
}

.candidate-course-play {
  display: grid;
  place-items: center;
  width: 24px;
  height: 24px;
  flex: none;
  border: 1px solid #b42c62;
  border-radius: 50%;
  color: var(--candidate-link);
}

.candidate-course-carousel > button {
  position: absolute;
  z-index: 1;
  top: 50%;
  display: grid;
  place-items: center;
  width: 28px;
  height: 28px;
  padding: 0;
  translate: 0 -50%;
  border: 1px solid var(--candidate-border);
  border-radius: 50%;
  background: #fff;
  color: var(--candidate-purple);
}

.candidate-course-prev { left: 4px; }
.candidate-course-next { right: 4px; }

.candidate-opportunity-grid {
  grid-template-columns: repeat(2, minmax(0, 1fr));
}

.candidate-opportunity-grid--expanded { align-items: start; }

.candidate-opportunity-scroll {
  max-height: min(44dvh, 340px);
  overflow-y: auto;
  overscroll-behavior-y: contain;
  scrollbar-gutter: stable;
  scrollbar-color: var(--candidate-link) var(--candidate-soft);
  scrollbar-width: thin;
  padding-inline-end: 6px;
}

.candidate-opportunity-progress {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 4px 8px;
  padding: 7px 0;
  border-top: 1px solid var(--candidate-border);
  color: var(--candidate-muted);
  font-size: 0.7rem;
}

.candidate-opportunity,
.candidate-goal {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 7px 0;
  border-top: 1px solid var(--candidate-border);
  color: var(--candidate-ink);
}

.candidate-opportunity:hover,
.candidate-goal:hover {
  color: var(--candidate-purple);
}

.candidate-opportunity > svg:last-child,
.candidate-goal > strong {
  margin-left: auto;
  color: var(--candidate-purple);
}

.candidate-profile-card {
  display: flex;
  align-items: center;
  gap: clamp(8px, 1vw, 15px);
}

.candidate-profile-card p {
  margin: 5px 0 8px;
  color: var(--candidate-muted);
  font-size: 0.77rem;
  line-height: 1.24;
}

.candidate-profile-ring {
  display: grid;
  place-items: center;
  flex: none;
  width: clamp(55px, 6.7vw, 91px);
  aspect-ratio: 1;
  padding: 7px;
  border-radius: 50%;
  background: conic-gradient(
    #51208d 0%,
    #992064 min(50%, var(--candidate-strength)),
    #e61945 var(--candidate-strength),
    #ebdfef 0
  );
}

.candidate-profile-ring strong {
  display: grid;
  place-items: center;
  width: 100%;
  height: 100%;
  border-radius: 50%;
  background: #fff;
  font-size: clamp(1rem, 1.85vw, 1.52rem);
}

.candidate-profile-card .candidate-dashboard-button,
.candidate-rewards-card .candidate-dashboard-button {
  background: var(--candidate-gradient);
  color: #fff;
}

.candidate-goal {
  font-size: 0.79rem;
}

.candidate-goal svg {
  color: #8791b3;
}

.candidate-goal svg[aria-label] {
  color: #0a866b;
}

.candidate-event-date {
  display: grid;
  place-content: center;
  min-width: 35px;
  min-height: 37px;
  flex: none;
  border-radius: 8px;
  background: #fae6f3;
  color: #8e124e;
  line-height: 1;
  text-align: center;
}

.candidate-event-date small {
  font-size: 0.63rem;
}

.candidate-list-status {
  margin: 5px 0 0;
  color: var(--candidate-muted);
  font-size: 0.79rem;
}

.candidate-course-section > .candidate-list-status {
  padding: 15px;
  border: 1px solid var(--candidate-border);
  border-radius: 12px;
  background: #fff;
}

.candidate-rewards-card {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
  padding: 17px 10px;
  background:
    radial-gradient(ellipse at 10% 105%, #ebd2ef 0 42%, transparent 42.5%),
    linear-gradient(135deg, #f6edf9, #fbdeed);
  text-align: center;
}

.candidate-rewards-card h2 {
  color: var(--candidate-purple);
}

.candidate-rewards-card > svg {
  color: #b77408;
}

@media (max-width: 1280px) {
  .candidate-shortcut-arrow {
    display: none;
  }
}

@media (max-width: 899px) {
  .candidate-dashboard {
    grid-template-columns: minmax(0, 1fr);
  }

  .candidate-dashboard-secondary {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .candidate-stats {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

@media (max-width: 620px) {
  .candidate-dashboard-primary,
  .candidate-dashboard-secondary {
    gap: 11px;
  }

  .candidate-welcome {
    min-height: 148px;
    border-radius: 13px;
  }

  .candidate-welcome-art {
    object-position: 68% center;
  }

  .candidate-welcome-copy {
    max-width: 72%;
  }

  .candidate-welcome h1 {
    font-size: clamp(1.08rem, 5vw, 1.45rem);
  }

  .candidate-welcome-links {
    display: none;
  }

  .candidate-shortcuts {
    gap: 6px;
  }

  .candidate-shortcut {
    flex-direction: column;
    gap: 4px;
    padding: 7px 3px;
  }

  .candidate-shortcut strong {
    font-size: 0.74rem;
  }

  .candidate-shortcut small {
    display: none;
  }

  .candidate-shortcut > svg:first-child {
    width: 21px;
    height: 21px;
  }

  .candidate-stat {
    min-height: 70px;
  }

  .candidate-stat-info {
    min-height: 50px;
  }

  .candidate-course-shelf {
    grid-auto-columns: min(85%, 260px);
  }

  .candidate-course-artwork {
    height: 87px;
  }

  .candidate-opportunity-grid,
  .candidate-dashboard-secondary {
    grid-template-columns: minmax(0, 1fr);
  }
}
`;

export default CandidateDashboard;
