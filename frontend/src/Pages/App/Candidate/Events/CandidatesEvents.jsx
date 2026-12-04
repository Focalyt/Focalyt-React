import React, { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { CalendarDays, MapPin, Play } from 'lucide-react';
import moment from 'moment';
import axios from 'axios';
import { resolveMediaUrl } from '../../../../utils/resolveMediaUrl';
import { CandidateDialog } from '../../../../Component/Layouts/App/Candidates/CandidatePortalViews';
import { useCandidateView, useCandidateViewState } from '../../../../Component/Layouts/App/Candidates/CandidateViewContext';
import { EmptyState, SearchAndFilters, SkeletonLoader } from '../Partials/CandidateExplore';

function EventCard({ event, expanded, onToggle, onApply, onPlay, bucketUrl }) {
  const thumbnail = resolveMediaUrl(bucketUrl, event.thumbnail);
  const video = resolveMediaUrl(bucketUrl, event.video);
  const from = moment(event.timing?.from || null);
  const to = moment(event.timing?.to || null);
  const closed = to.isValid() && to.isBefore(moment());
  const location = [event.location?.city, event.location?.state].filter(Boolean).join(', ');
  const sectionId = 'candidate-event-' + event._id;

  return (
    <article className="candidate-explore-card candidate-event-card">
      {thumbnail && <img className="candidate-event-thumbnail" src={thumbnail} alt="" loading="lazy" />}
      <div className="candidate-explore-card-heading">
        <span className="candidate-explore-logo"><CalendarDays size={20} aria-hidden="true" /></span>
        <div><h2>{event.eventTitle}</h2><p className="candidate-explore-secondary">{[event.eventType, event.eventMode].filter(Boolean).join(' · ')}</p></div>
      </div>
      {from.isValid() && <p>{from.format('DD MMM YYYY, h:mm A')}{to.isValid() && ' – ' + to.format('DD MMM YYYY, h:mm A')}</p>}
      {location && <p className="candidate-event-location"><MapPin aria-hidden="true" size={16} /> {location}</p>}
      <div className="candidate-event-detail" data-expanded={expanded}>
        <div id={sectionId} aria-hidden={!expanded}>
          {event.description && <p>{event.description}</p>}
          {event.location?.fullAddress && <p>{event.location.fullAddress}</p>}
          {event.guidelines && <p className="candidate-event-guidelines"><strong>Guidelines</strong><br />{event.guidelines}</p>}
          {!event.description && !event.location?.fullAddress && !event.guidelines && <p>Registration {closed ? 'closed' : 'open'}.</p>}
        </div>
      </div>
      <div className="candidate-explore-actions">
        <button className="candidate-explore-button" type="button" aria-expanded={expanded} aria-controls={sectionId} onClick={onToggle}>
          {expanded ? 'Hide details' : 'View details'}
        </button>
        <button className="candidate-explore-button candidate-explore-button--primary" type="button" disabled={closed} onClick={onApply}>
          {closed ? 'Registration closed' : 'Apply Now'}
        </button>
        {video && <button className="candidate-explore-button" aria-label="Play event video" type="button" onClick={() => onPlay(video)}>
          <Play size={16} />
        </button>}
      </div>
    </article>
  );
}

export default function CandidatesEvents() {
  const backendUrl = process.env.REACT_APP_MIPIE_BACKEND_URL;
  const bucketUrl = process.env.REACT_APP_MIPIE_BUCKET_URL;
  const { refreshDashboard } = useCandidateView();
  const [searchParams] = useSearchParams();
  const requestedEvent = searchParams.get('event');
  const [events, setEvents] = useState(null);
  const [loadError, setLoadError] = useState(false);
  const [search, setSearch] = useCandidateViewState('events:search', '');
  const [mode, setMode] = useCandidateViewState('events:mode', '');
  const [expanded, setExpanded] = useState(requestedEvent);
  const [action, setAction] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const requestInProgress = useRef(false);
  const modes = [...new Set((events || []).map(event => event.eventMode).filter(Boolean))];
  const visibleEvents = (events || []).filter(event => event._id === requestedEvent ||
    ((!mode || event.eventMode === mode) && [event.eventTitle, event.eventType, event.location?.city]
      .some(value => value?.toLowerCase().includes(search.trim().toLowerCase()))));
  const selectedEvent = visibleEvents.find(event => event._id === requestedEvent);
  const results = selectedEvent ? [selectedEvent, ...visibleEvents.filter(event => event !== selectedEvent)] : visibleEvents;

  useEffect(() => setExpanded(requestedEvent), [requestedEvent]);

  useEffect(() => {
    const controller = new AbortController();
    axios.get(backendUrl + '/candidate/event', {
      headers: { 'x-auth': localStorage.getItem('token') },
      signal: controller.signal,
    }).then(({ data }) => {
      if (!controller.signal.aborted) setEvents(data.events || []);
    }).catch(() => {
      if (!controller.signal.aborted) setLoadError(true);
    });
    return () => controller.abort();
  }, [backendUrl]);

  const closeAction = () => {
    if (!submitting) setAction(null);
  };

  const apply = async () => {
    if (requestInProgress.current) return;
    requestInProgress.current = true;
    setSubmitting(true);
    setError('');
    try {
      const { data } = await axios.post(backendUrl + '/candidate/apply-event', { eventId: action.event._id }, {
        headers: { 'x-auth': localStorage.getItem('token') },
      });
      if (!data.status) {
        setError(data.message || 'Could not apply. Please try again.');
        return;
      }
      setEvents(previous => previous.filter(event => event._id !== action.event._id));
      setAction({ kind: 'success' });
      refreshDashboard?.();
    } catch (error) {
      setError(error.response?.data?.message || 'Could not apply. Please try again.');
    } finally {
      requestInProgress.current = false;
      setSubmitting(false);
    }
  };

  return (
    <>
      <SearchAndFilters label="Search events" value={search} onChange={setSearch}>
        <label>Event mode
          <select value={mode} onChange={event => setMode(event.target.value)}>
            <option value="">All modes</option>
            {modes.map(value => <option key={value}>{value}</option>)}
          </select>
        </label>
      </SearchAndFilters>
      {loadError ? <EmptyState title="Events are temporarily unavailable" /> : !events ? <SkeletonLoader label="Loading events" /> :
        results.length ? <div className="candidate-explore-grid">
          {results.map(event => <EventCard key={event._id} event={event} bucketUrl={bucketUrl} expanded={expanded === event._id}
            onToggle={() => setExpanded(expanded === event._id ? null : event._id)}
            onPlay={video => setAction({ kind: 'video', video })}
            onApply={() => { setError(''); setAction({ kind: 'apply', event }); }} />)}
        </div> : <EmptyState title="No events found">Try adjusting your search or filters.</EmptyState>}
      <CandidateDialog open={Boolean(action)} onClose={closeAction}
        title={action?.kind === 'success' ? 'Application submitted' : action?.kind === 'video' ? 'Event video' : 'Apply for event'}
        footer={action?.kind === 'apply' ? <>
          <button className="candidate-explore-button" type="button" onClick={closeAction} disabled={submitting}>Cancel</button>
          <button className="candidate-explore-button candidate-explore-button--primary" type="button" onClick={apply} disabled={submitting}>
            {submitting ? 'Applying…' : 'Confirm application'}
          </button>
        </> : action?.kind === 'success' && <>
          <button className="candidate-explore-button" type="button" onClick={closeAction}>Done</button>
          <Link className="candidate-explore-button candidate-explore-button--primary" to="/candidate/myProfile">Update my profile</Link>
        </>}>
        {action?.kind === 'video' ? <video className="candidate-event-video" src={action.video} controls /> :
          action?.kind === 'success' ? <p>You have successfully applied for the event.</p> :
            action?.event && <><p>Submit your application for {action.event.eventTitle}?</p>{error && <p role="alert">{error}</p>}</>}
      </CandidateDialog>
    </>
  );
}
