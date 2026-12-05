import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { StatusBadge } from '../Components/cms/StatusBadge';
import { useClub } from '../../../../contexts/ClubContext';
import { isApprovedMemberStatus } from '../../../../config/club/membership';
import { isPositionsFeatureEnabled } from '../../../../services/club/clubService';

const initials = (name = '') =>
  String(name)
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() || '')
    .join('') || '?';

export const PositionsStudentPage = () => {
  const { state, requestPosition, getClubPath, getMembershipStatus } = useClub();
  const [note, setNote] = useState('');
  const [positionId, setPositionId] = useState('');
  const featureEnabled = isPositionsFeatureEnabled(state);

  const approvedClubIds = useMemo(() => {
    const ids = new Set();
    (state.clubs || []).forEach((club) => {
      const status = getMembershipStatus ? getMembershipStatus(club.id) : null;
      if (status && isApprovedMemberStatus(status)) {
        ids.add(String(club.id));
        return;
      }
      const mine = (club.members || []).find(
        (member) => String(member.studentId) === String(state.currentStudent?.id)
      );
      if (mine && isApprovedMemberStatus(mine.status)) ids.add(String(club.id));
    });
    return ids;
  }, [state.clubs, state.currentStudent?.id, getMembershipStatus]);

  const openPositions = useMemo(
    () =>
      (state.positions || []).filter(
        (position) =>
          position.status !== 'Filled' &&
          approvedClubIds.has(String(position.clubId)) &&
          (Number(position.filledSeats) || (position.holders || []).length) <
            Math.max(1, Number(position.seats) || 1)
      ),
    [state.positions, approvedClubIds]
  );

  useEffect(() => {
    if (!openPositions.some((p) => p.id === positionId)) {
      setPositionId(openPositions[0]?.id || '');
    }
  }, [openPositions, positionId]);

  const clubName = (id) => state.clubs.find((c) => c.id === id)?.name || 'Club';
  const posTitle = (id) => state.positions.find((p) => p.id === id)?.title || 'Position';
  const selected = state.positions.find((p) => p.id === positionId);

  const mine = useMemo(
    () =>
      (state.positionRequests || []).filter(
        (r) => String(r.studentId) === String(state.currentStudent?.id)
      ),
    [state.positionRequests, state.currentStudent?.id]
  );

  const handleSubmit = (e) => {
    e.preventDefault();
    if (!featureEnabled || !positionId) return;
    const position = state.positions.find((p) => p.id === positionId);
    if (!position) return;
    requestPosition({ positionId: position.id, clubId: position.clubId, note });
    setNote('');
  };

  return (
    <div className="section-white club-pos-student">
      <div className="club-container">
        <header className="club-pos__header">
          <div>
            <p className="club-pos__eyebrow">Office bearers</p>
            <h1>Positions</h1>
            <p>Apply for open roles in clubs you have joined.</p>
          </div>
        </header>

        {approvedClubIds.size === 0 ? (
          <div className="club-pos__empty club-pos__empty--block">
            <p>Join a club first</p>
            <span>Only approved members can apply for positions.</span>
            <Link className="fc-btn fc-btn-primary fc-btn-sm" to={getClubPath('clubs')}>
              Browse clubs
            </Link>
          </div>
        ) : !featureEnabled ? (
          <div className="club-pos__empty club-pos__empty--block">
            <p>Applications closed</p>
            <span>Club Admin has paused new applications for now.</span>
          </div>
        ) : (
          <form className="club-pos__panel club-pos__panel--form" onSubmit={handleSubmit}>
            <h2>Apply for a role</h2>
            <div className="form-grid">
              <div className="form-field">
                <label className="form-label" htmlFor="pos-select">
                  Open role
                </label>
                <select
                  id="pos-select"
                  className="form-select"
                  value={positionId}
                  onChange={(e) => setPositionId(e.target.value)}
                >
                  {openPositions.length === 0 ? (
                    <option value="">No open roles</option>
                  ) : (
                    openPositions.map((p) => {
                      const filled = Number(p.filledSeats) || (p.holders || []).length;
                      const seats = Math.max(1, Number(p.seats) || 1);
                      return (
                        <option key={p.id} value={p.id}>
                          {p.title} — {clubName(p.clubId)} ({filled}/{seats}
                          {p.termLabel ? ` · ${p.termLabel}` : ''})
                        </option>
                      );
                    })
                  )}
                </select>
              </div>
              <div className="form-field">
                <label className="form-label" htmlFor="pos-note">
                  Short note
                </label>
                <input
                  id="pos-note"
                  className="form-input"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="Why you’re a fit"
                />
              </div>
            </div>
            {selected?.description ? <p className="club-pos__desc">{selected.description}</p> : null}
            <div className="club-pos__form-footer">
              <button
                type="submit"
                className="fc-btn fc-btn-primary fc-btn-sm"
                disabled={openPositions.length === 0}
              >
                Submit application
              </button>
            </div>
          </form>
        )}

        <section className="club-pos__section">
          <div className="club-pos__section-label">
            <h2>Your applications</h2>
            <span>{mine.length}</span>
          </div>

          {mine.length === 0 ? (
            <div className="club-pos__empty">
              <p>No applications yet</p>
              <span>When you apply, status updates will show here.</span>
            </div>
          ) : (
            <div className="club-pos__list club-pos__list--stack">
              {mine.map((request) => (
                <article key={request.id} className="club-pos__app">
                  <div className="club-pos__app-main">
                    <div className="club-pos__mark club-pos__mark--soft" aria-hidden>
                      {initials(posTitle(request.positionId))}
                    </div>
                    <div>
                      <div className="club-pos__title-row">
                        <h3>{posTitle(request.positionId)}</h3>
                        <StatusBadge status={request.status} />
                      </div>
                      <p className="club-pos__meta">
                        {clubName(request.clubId)}
                        {request.requestedAt ? ` · ${request.requestedAt}` : ''}
                      </p>
                      {request.note ? <p className="club-pos__note">{request.note}</p> : null}
                    </div>
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};

export default PositionsStudentPage;
