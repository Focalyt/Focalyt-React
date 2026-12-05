import React from 'react';
import { Bookmark, Calendar, MapPin, Users, X } from 'lucide-react';
import { useClub } from '../../../../contexts/ClubContext';
import { modeLabel } from '../../../../config/club/labels';
import { studentCanActInClub } from '../../../../config/club/membership';
import { useCandidateView } from '../../../../Component/Layouts/App/Candidates/CandidateViewContext';

export const ActivityDetailModal = ({ activity, onClose }) => {
  const { inDashboard } = useCandidateView();
  const details = React.useRef(null);
  const {
    state,
    mode,
    isActivitySaved,
    isActivityRegistered,
    toggleSaveActivity,
    registerForActivity,
    cancelActivityRegistration,
  } = useClub();

  React.useEffect(() => {
    if (inDashboard && activity?.id) details.current?.scrollIntoView?.({ block: 'nearest' });
  }, [inDashboard, activity?.id]);

  if (!activity) return null;

  const liveActivity = state.activities.find((a) => a.id === activity.id) || activity;
  const saved = isActivitySaved(liveActivity.id);
  const registered = isActivityRegistered(liveActivity.id);
  const club = state.clubs.find((c) => c.id === liveActivity.clubId);
  const inCharge = state.people.find((p) => p.id === liveActivity.inChargeId);
  const seatsLeft = Math.max(0, liveActivity.capacity - liveActivity.registrations.length);
  const isFull = seatsLeft === 0;
  const canJoinEvent =
    mode !== 'student' || studentCanActInClub(state.clubs, state.currentStudent, liveActivity.clubId);

  return (
    <div
      ref={details}
      className={inDashboard ? 'candidate-dashboard-subsection' : 'fc-modal-backdrop'}
      role={inDashboard ? 'region' : 'dialog'}
      aria-modal={inDashboard ? undefined : true}
      aria-labelledby="activity-detail-modal-title"
      onClick={inDashboard ? undefined : onClose}
    >
      <div className="fc-modal-panel club-event-sheet" onClick={(e) => e.stopPropagation()}>
        <div className="fc-modal-header">
          <div className="club-event-sheet-heading">
            <span className="pill pill-pink">{modeLabel(liveActivity.mode)}</span>
            <h2 id="activity-detail-modal-title">{liveActivity.title}</h2>
          </div>
          <button
            type="button"
            className="fc-btn fc-btn-ghost fc-btn-sm"
            onClick={onClose}
            aria-label="Close"
          >
            <X size={20} />
          </button>
        </div>

        <div className="fc-modal-body club-event-sheet-body">
          {club && <p className="club-activity-club">{club.name}</p>}
          <p className="club-event-sheet-summary">{liveActivity.summary}</p>

          <p className="club-event-sheet-line">
            <Calendar size={15} />
            {liveActivity.date} · {liveActivity.time}
          </p>
          <p className="club-event-sheet-line">
            <MapPin size={15} />
            {liveActivity.location}
          </p>
          {inCharge && (
            <p className="club-event-sheet-line">
              Run by {inCharge.name}
            </p>
          )}
          <p className="club-event-sheet-line">
            <Users size={15} />
            {registered
              ? 'You joined'
              : isFull
                ? 'Full'
                : `${seatsLeft} ${seatsLeft === 1 ? 'seat' : 'seats'} left`}
          </p>
        </div>

        <div className="fc-modal-footer club-event-sheet-footer">
          <button
            type="button"
            className={`club-card-save-btn ${saved ? 'is-saved' : ''}`}
            onClick={() => toggleSaveActivity(liveActivity.id)}
            aria-label={saved ? 'Remove from saved' : 'Save this event'}
            aria-pressed={saved}
            title={saved ? 'Saved' : 'Save'}
          >
            <Bookmark size={16} fill={saved ? 'currentColor' : 'none'} />
          </button>

          {registered ? (
            <button
              type="button"
              className="fc-btn fc-btn-secondary"
              onClick={() => cancelActivityRegistration(liveActivity.id)}
            >
              Leave event
            </button>
          ) : (
            <button
              type="button"
              className="fc-btn fc-btn-primary"
              disabled={isFull || !canJoinEvent}
              title={
                !canJoinEvent
                  ? 'Join this club and get approved before registering.'
                  : undefined
              }
              onClick={() => registerForActivity(liveActivity.id)}
            >
              {!canJoinEvent ? 'Join club first' : isFull ? 'Full' : 'Join event'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
