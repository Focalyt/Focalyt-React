import React, { useRef } from 'react';
import axios from 'axios';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { Link, MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { CandidateViewContext, useCandidateViewState } from './CandidateViewContext';
import { CandidateDialog, CandidateWorkspaceViews, useDashboardSectionRoute } from './CandidatePortalViews';
import { ListingMedia } from '../../../../Pages/App/Candidate/Partials/CandidateExplore';
import { JobCard } from '../../../../Pages/App/Candidate/Jobs/JobCard';
import CandidatesJobs from '../../../../Pages/App/Candidate/Jobs/CandidatesJobs';
import { candidateDestinations, candidatePath } from './CandidatePortalNavigation';

jest.mock('axios', () => ({ get: jest.fn() }));

function JobList() {
  const { pathname } = useLocation();
  const [search, setSearch] = useCandidateViewState('test-search', '');
  return (
    <>
      <input aria-label="Search jobs" value={search} onChange={event => setSearch(event.target.value)} />
      <span data-testid="list-path">{pathname}</span>
      <Link to="/candidate/job/123">View details</Link>
      <Link to="/candidate/club/clubs/wellness">View club</Link>
    </>
  );
}

function Harness() {
  const { section, location, isHome } = useDashboardSectionRoute();
  const navigate = useNavigate();
  const preferences = useRef(new Map());
  const details = location.pathname.includes('/job/');
  return (
    <CandidateViewContext.Provider value={{ preferences: preferences.current }}>
      <nav aria-label="Candidate sidebar">
        {candidateDestinations.map(([name, path]) => <Link key={path} to={candidatePath(path)}>{name}</Link>)}
      </nav>
      {(isHome || section) && <>
        <Link to="/candidate/searchjob">Dashboard jobs</Link>
        <Link to="/candidate/searchcourses">Dashboard courses</Link>
        <Link to="/candidate/course/456">Dashboard course</Link>
      </>}
      <CandidateWorkspaceViews section={section} location={location} isHome={isHome} navigate={navigate}
        dashboard={<main>Dashboard widgets</main>}>
        {details ? <p>{section ? 'Job description' : 'Direct job details'}</p> : <JobList />}
      </CandidateWorkspaceViews>
    </CandidateViewContext.Provider>
  );
}

function openAt(path) {
  return render(
    <MemoryRouter initialEntries={[path]} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <Routes><Route path="/candidate" element={<Harness />}><Route path="*" element={<></>} /></Route></Routes>
    </MemoryRouter>
  );
}

test('opens details from the dashboard and restores search on back and reopen', () => {
  openAt('/candidate/dashboard');
  fireEvent.click(screen.getByRole('link', { name: 'Dashboard jobs' }));
  expect(screen.getByRole('region', { name: 'Jobs' })).toBeVisible();
  expect(screen.queryByText('Dashboard widgets')).toBeNull();
  expect(screen.queryByRole('dialog')).toBeNull();
  const search = screen.getByRole('textbox', { name: 'Search jobs' });
  fireEvent.change(search, { target: { value: 'Design' } });
  fireEvent.click(screen.getByRole('link', { name: 'View details' }));
  expect(screen.getByRole('dialog', { name: 'Job details' })).toHaveAttribute('data-candidate-dialog', 'drawer');
  expect(screen.queryByText('Dashboard widgets')).toBeNull();
  expect(screen.getByTestId('list-path')).toHaveTextContent('/candidate/searchjob');
  fireEvent.click(screen.getByRole('button', { name: 'Back to Jobs' }));
  expect(screen.getByRole('textbox', { name: 'Search jobs' })).toHaveValue('Design');
  fireEvent.click(screen.getByRole('button', { name: 'Back to Dashboard' }));
  expect(screen.queryByRole('region')).toBeNull();
  fireEvent.click(screen.getByRole('link', { name: 'Dashboard jobs' }));
  expect(screen.getByRole('textbox', { name: 'Search jobs' })).toHaveValue('Design');
});

test('the course drawer back arrow returns to the dashboard without opening Courses', () => {
  openAt('/candidate/dashboard');
  fireEvent.click(screen.getByRole('link', { name: 'Dashboard course' }));
  expect(screen.getByRole('dialog', { name: 'Course details' })).toHaveAttribute('data-candidate-dialog', 'drawer');
  expect(screen.getByText('Dashboard widgets')).toBeVisible();
  expect(screen.getByRole('link', { name: 'Dashboard jobs' })).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Back to Dashboard' }));
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(screen.queryByRole('region', { name: 'Courses' })).toBeNull();
});

test('the course drawer close button returns to Courses when opened there', () => {
  openAt('/candidate/dashboard');
  fireEvent.click(screen.getByRole('link', { name: 'Dashboard courses' }));
  expect(screen.getByRole('region', { name: 'Courses' })).toBeVisible();
  expect(screen.queryByText('Dashboard widgets')).toBeNull();
  fireEvent.click(screen.getByRole('link', { name: 'Dashboard course' }));
  expect(screen.getByRole('dialog', { name: 'Course details' })).toHaveAttribute('data-candidate-dialog', 'drawer');
  expect(screen.getByRole('region', { name: 'Courses' })).toBeVisible();
  expect(screen.queryByText('Dashboard widgets')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Close dialog' }));
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(screen.getByRole('region', { name: 'Courses' })).toBeVisible();
});

test('every sidebar destination opens its page without dashboard widgets above it', () => {
  openAt('/candidate/dashboard');
  const sidebar = within(screen.getByRole('navigation', { name: 'Candidate sidebar' }));
  for (const [name, path] of candidateDestinations) {
    if (path === 'dashboard') continue;
    fireEvent.click(sidebar.getByRole('link', { name, exact: true }));
    expect(screen.queryByText('Dashboard widgets')).toBeNull();
    expect(screen.getByTestId('list-path')).toHaveTextContent(path === 'club/discover' ? '/candidate/club/clubs' : candidatePath(path));
    fireEvent.click(sidebar.getByRole('link', { name: 'Dashboard', exact: true }));
    expect(screen.getByText('Dashboard widgets')).toBeVisible();
  }
});

test('a club detail drawer keeps the Clubs page behind it', () => {
  openAt('/candidate/dashboard');
  fireEvent.click(within(screen.getByRole('navigation', { name: 'Candidate sidebar' })).getByRole('link', { name: 'Clubs' }));
  fireEvent.click(screen.getByRole('link', { name: 'View club' }));
  expect(screen.getByRole('dialog', { name: 'Club details' })).toBeVisible();
  expect(screen.getByRole('region', { name: 'Clubs' })).toBeVisible();
  expect(screen.queryByText('Dashboard widgets')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Back to Clubs' }));
  expect(screen.getByRole('region', { name: 'Clubs' })).toBeVisible();
  expect(screen.queryByRole('dialog')).toBeNull();
});

test('replaces a failed course photo with a fallback and then an inline icon', () => {
  render(<ListingMedia src="/missing-course.jpg" fallback="/default-course.jpg" alt="Course photo" />);
  expect(screen.getByRole('img', { name: 'Course photo' })).toHaveAttribute('src', '/missing-course.jpg');
  fireEvent.error(screen.getByRole('img', { name: 'Course photo' }));
  expect(screen.getByRole('img', { name: 'Course photo' })).toHaveAttribute('src', '/default-course.jpg');
  fireEvent.error(screen.getByRole('img', { name: 'Course photo' }));
  expect(screen.getByRole('img', { name: 'Course photo' })).toHaveClass('candidate-media-placeholder');
});

test('restores the selected tab when reopening a dashboard section', () => {
  openAt('/candidate/dashboard');
  fireEvent.click(screen.getByRole('link', { name: 'Dashboard jobs' }));
  fireEvent.click(screen.getByRole('link', { name: 'Offers' }));
  fireEvent.click(screen.getByRole('button', { name: 'Back to Dashboard' }));
  fireEvent.click(screen.getByRole('link', { name: 'Dashboard jobs' }));
  expect(screen.getByRole('link', { name: 'Offers' })).toHaveAttribute('aria-current', 'page');
});

test('direct Courses URLs show the icon tabs and highlight the current page', () => {
  openAt('/candidate/appliedCourses');
  const tabs = within(screen.getByRole('navigation', { name: 'Courses' }));
  const applied = tabs.getByRole('link', { name: 'Applied' });
  expect(applied).toHaveAttribute('aria-current', 'page');
  expect(applied.querySelector('svg')).toBeInTheDocument();
  fireEvent.click(tabs.getByRole('link', { name: 'Pending Fees' }));
  expect(tabs.getByRole('link', { name: 'Pending Fees' })).toHaveAttribute('aria-current', 'page');
  expect(screen.queryByText('Dashboard widgets')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Back to Dashboard' }));
  expect(screen.getByText('Dashboard widgets')).toBeVisible();
});

test('direct Jobs URLs show the icon tabs and open details over Jobs', () => {
  openAt('/candidate/searchjob');
  const tabs = within(screen.getByRole('navigation', { name: 'Jobs' }));
  expect(tabs.getByRole('link', { name: 'Explore' })).toHaveAttribute('aria-current', 'page');
  expect(tabs.getByRole('link', { name: 'Interviews' }).querySelector('svg')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('link', { name: 'View details' }));
  expect(screen.getByRole('dialog', { name: 'Job details' })).toBeVisible();
  expect(screen.queryByText('Dashboard widgets')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Back to Jobs' }));
  expect(screen.getByRole('navigation', { name: 'Jobs' })).toBeVisible();
});

test('renders a direct job URL as a standalone page', () => {
  openAt('/candidate/job/123?apply=1');
  expect(screen.getByText('Direct job details')).toBeInTheDocument();
  expect(screen.queryByRole('dialog')).toBeNull();
});

test('Escape closes a compact dialog', () => {
  const close = jest.fn();
  render(<CandidateDialog open title="Apply for job" onClose={close}>Review the role</CandidateDialog>);
  fireEvent.keyDown(document, { key: 'Escape' });
  expect(close).toHaveBeenCalledTimes(1);
});

test('job listing card keeps its details, video, and application actions', () => {
  const onPlayVideo = jest.fn();
  const onShare = jest.fn();
  const job = {
    _id: 'assembly-1',
    title: 'Assembly Operator',
    _company: { name: 'Dixon Technology', logo: 'https://example.com/dixon.png' },
    city: { name: 'Chennai' },
    jobType: 'Full Time',
    isFixed: true,
    amount: 15500,
    _techSkills: [{ name: 'Assembly' }],
    jobVideo: 'assembly.mp4',
    jobVideoThumbnail: 'https://example.com/assembly.jpg',
    thumbnail: 'https://example.com/legacy-assembly.jpg',
    verified: true,
  };
  render(
    <MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <JobCard job={job} onPlayVideo={onPlayVideo} onShare={onShare} />
    </MemoryRouter>
  );

  expect(screen.getByText('Dixon Technology')).toBeVisible();
  expect(screen.getByText('Chennai')).toBeVisible();
  expect(screen.getByText('Full Time')).toBeVisible();
  expect(screen.getByText('₹15,500')).toBeVisible();
  const thumbnail = screen.getByRole('button', { name: 'Play video for Assembly Operator' }).querySelector('img');
  expect(thumbnail).toHaveAttribute('src', 'https://example.com/assembly.jpg');
  fireEvent.error(thumbnail);
  expect(thumbnail).toHaveAttribute('src', 'https://example.com/legacy-assembly.jpg');
  fireEvent.error(thumbnail);
  expect(thumbnail).toHaveAttribute('src', 'https://example.com/dixon.png');
  fireEvent.error(thumbnail);
  expect(thumbnail).toHaveAttribute('src', '/Assets/public_assets/images/newjoblisting/course_img.jpg');
  expect(screen.getByRole('img', { name: 'Verified listing' })).toBeVisible();
  expect(screen.getByRole('link', { name: 'View Detail' })).toHaveAttribute('href', '/candidate/job/assembly-1');
  expect(screen.getByRole('link', { name: 'Apply' })).toHaveAttribute('href', '/candidate/job/assembly-1?apply=1');
  fireEvent.click(screen.getByRole('button', { name: 'Play video for Assembly Operator' }));
  fireEvent.click(screen.getByRole('button', { name: 'Share' }));
  expect(onPlayVideo).toHaveBeenCalledWith('assembly.mp4');
  expect(onShare).toHaveBeenCalledWith('assembly-1', 'Assembly Operator', 'Dixon Technology');
});

test('jobs with no uploaded thumbnail show the default and open a controllable video', async () => {
  axios.get.mockImplementation(url => Promise.resolve({ data: url.includes('/candidate/searchjob?')
    ? { jobs: [
      { _id: 'job-video', title: 'Assembly Operator', jobVideo: 'https://example.com/job.mp4' },
      { _id: 'job-photo', title: 'AI Trainer' },
    ] } : {} }));
  render(
    <MemoryRouter initialEntries={['/candidate/searchjob']} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <CandidatesJobs />
    </MemoryRouter>
  );

  const play = await screen.findByRole('button', { name: 'Play video for Assembly Operator' });
  expect(play.querySelector('img')).toHaveAttribute('src', '/Assets/public_assets/images/newjoblisting/course_img.jpg');
  expect(screen.getByRole('heading', { name: 'AI Trainer' })).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Play video for AI Trainer' })).toBeNull();
  expect(screen.queryByRole('img', { name: 'Verified listing' })).toBeNull();
  fireEvent.click(play);
  const dialog = screen.getByRole('dialog', { name: 'Job video' });
  const video = dialog.querySelector('video');
  expect(video).toHaveAttribute('src', 'https://example.com/job.mp4');
  expect(video).toHaveAttribute('controls');
  fireEvent.click(video);
  expect(screen.getByRole('dialog', { name: 'Job video' })).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Close dialog' }));
  expect(screen.queryByRole('dialog', { name: 'Job video' })).toBeNull();
  expect(dialog.querySelector('video')).toBeNull();
});
