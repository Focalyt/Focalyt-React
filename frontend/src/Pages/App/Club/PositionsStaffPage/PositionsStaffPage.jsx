import React, { useEffect, useMemo, useState } from 'react';
import { Plus } from 'lucide-react';
import { Can } from '../Components/cms/Can';
import { StatusBadge } from '../Components/cms/StatusBadge';
import { useClub } from '../../../../contexts/ClubContext';
import { usePermission } from '../hooks/usePermission';
import { isPositionsFeatureEnabled } from '../../../../services/club/clubService';
import { staffManageableClubs } from '../../../../services/club/clubLiveState';

const defaultForm = (clubId = '') => ({
  title: '',
  clubId,
  description: '',
  seats: 1,
  termLabel: '',
  termStart: '',
  termEnd: '',
});

const initials = (name = '') =>
  String(name)
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() || '')
    .join('') || '?';

export const PositionsStaffPage = () => {
  const { state, upsertPosition, deletePosition, reviewPositionRequest, setPositionsFeatureEnabled } = useClub();
  const { can } = usePermission();
  const manageableClubs = staffManageableClubs(state.clubs);
  const [form, setForm] = useState(defaultForm(manageableClubs[0]?.id || ''));
  const [showCreate, setShowCreate] = useState(false);

  useEffect(() => {
    if (!form.clubId && manageableClubs[0]?.id) {
      setForm((prev) => ({ ...prev, clubId: manageableClubs[0].id }));
    }
  }, [form.clubId, manageableClubs]);

  const clubName = (id) => state.clubs.find((club) => club.id === id)?.name || '—';
  const posTitle = (id) => state.positions.find((position) => position.id === id)?.title || '—';
  const featureEnabled = isPositionsFeatureEnabled(state);

  const manageableIds = useMemo(
    () => new Set(manageableClubs.map((club) => String(club.id))),
    [manageableClubs]
  );

  const visiblePositions = useMemo(
    () => (state.positions || []).filter((position) => manageableIds.has(String(position.clubId))),
    [state.positions, manageableIds]
  );

  const openRequests = useMemo(
    () =>
      (state.positionRequests || []).filter(
        (request) =>
          manageableIds.has(String(request.clubId)) &&
          (request.status === 'Pending' || request.status === 'Recommended')
      ),
    [state.positionRequests, manageableIds]
  );

  const submitCreate = (e) => {
    e.preventDefault();
    upsertPosition({
      ...form,
      seats: Number(form.seats) || 1,
      status: 'Open',
    });
    setForm(defaultForm(form.clubId));
    setShowCreate(false);
  };

  return (
    <div className="club-list-page club-pos">
      <header className="club-pos__header">
        <div>
          <p className="club-pos__eyebrow">Office bearers</p>
          <h1>Positions</h1>
          <p>Create roles and appoint students for the academic term.</p>
        </div>
        <div className="club-pos__header-actions">
          <Can permission="positions.manageFeature">
            <button
              type="button"
              className={`fc-btn fc-btn-sm ${featureEnabled ? 'fc-btn-outline' : 'fc-btn-primary'}`}
              onClick={() => setPositionsFeatureEnabled(!featureEnabled)}
            >
              {featureEnabled ? 'Close applications' : 'Open applications'}
            </button>
          </Can>
          {can('positions.create') ? (
            <button
              type="button"
              className="fc-btn fc-btn-primary fc-btn-sm"
              onClick={() => setShowCreate((v) => !v)}
            >
              {showCreate ? 'Cancel' : (
                <>
                  <Plus size={15} /> Add role
                </>
              )}
            </button>
          ) : null}
        </div>
      </header>

      <div className={`club-pos__status ${featureEnabled ? 'is-open' : 'is-closed'}`}>
        <span className="club-pos__status-dot" />
        {featureEnabled ? 'Applications open for students' : 'Applications closed'}
      </div>

      {can('positions.create') && showCreate ? (
        <form className="club-pos__panel club-pos__panel--form" onSubmit={submitCreate}>
          <h2>New role</h2>
          <div className="form-grid">
            <div className="form-field">
              <label className="form-label">Title</label>
              <input
                className="form-input"
                value={form.title}
                onChange={(e) => setForm({ ...form, title: e.target.value })}
                placeholder="President, Secretary, Treasurer…"
                required
              />
            </div>
            <div className="form-field">
              <label className="form-label">Club</label>
              <select
                className="form-select"
                value={form.clubId}
                onChange={(e) => setForm({ ...form, clubId: e.target.value })}
                required
              >
                <option value="">{manageableClubs.length ? 'Select club' : 'No clubs'}</option>
                {manageableClubs.map((club) => (
                  <option key={club.id} value={club.id}>
                    {club.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="form-field">
              <label className="form-label">Seats</label>
              <input
                className="form-input"
                type="number"
                min="1"
                value={form.seats}
                onChange={(e) => setForm({ ...form, seats: e.target.value })}
              />
            </div>
            <div className="form-field">
              <label className="form-label">Term</label>
              <input
                className="form-input"
                value={form.termLabel}
                onChange={(e) => setForm({ ...form, termLabel: e.target.value })}
                placeholder="2025–26"
              />
            </div>
            <div className="form-field">
              <label className="form-label">Start</label>
              <input
                className="form-input"
                type="date"
                value={form.termStart}
                onChange={(e) => setForm({ ...form, termStart: e.target.value })}
              />
            </div>
            <div className="form-field">
              <label className="form-label">End</label>
              <input
                className="form-input"
                type="date"
                value={form.termEnd}
                onChange={(e) => setForm({ ...form, termEnd: e.target.value })}
              />
            </div>
            <div className="form-field full-width">
              <label className="form-label">Description</label>
              <input
                className="form-input"
                value={form.description}
                onChange={(e) => setForm({ ...form, description: e.target.value })}
                placeholder="What this role does"
                required
              />
            </div>
          </div>
          <div className="club-pos__form-footer">
            <button type="submit" className="fc-btn fc-btn-primary fc-btn-sm">
              Create role
            </button>
          </div>
        </form>
      ) : null}

      <section className="club-pos__section">
        <div className="club-pos__section-label">
          <h2>Roles</h2>
          <span>{visiblePositions.length}</span>
        </div>

        {visiblePositions.length === 0 ? (
          <div className="club-pos__empty">
            <p>No roles yet</p>
            <span>Add President, Secretary, or Captain for a club.</span>
          </div>
        ) : (
          <div className="club-pos__list">
            {visiblePositions.map((position) => {
              const filled = Number(position.filledSeats) || (position.holders || []).length;
              const seats = Math.max(1, Number(position.seats) || 1);
              const holders = position.holders || [];
              const pct = Math.min(100, Math.round((filled / seats) * 100));
              return (
                <article key={position.id} className="club-pos__card">
                  <div className="club-pos__card-top">
                    <div className="club-pos__mark" aria-hidden>
                      {initials(position.title)}
                    </div>
                    <div className="club-pos__card-copy">
                      <div className="club-pos__title-row">
                        <h3>{position.title}</h3>
                        <StatusBadge status={position.status} />
                      </div>
                      <p className="club-pos__meta">
                        {clubName(position.clubId)}
                        {position.termLabel ? ` · ${position.termLabel}` : ''}
                      </p>
                    </div>
                  </div>

                  {position.description ? <p className="club-pos__desc">{position.description}</p> : null}

                  <div className="club-pos__seat">
                    <div className="club-pos__seat-track">
                      <div className="club-pos__seat-fill" style={{ width: `${pct}%` }} />
                    </div>
                    <span>
                      {filled}/{seats} seated
                    </span>
                  </div>

                  <div className="club-pos__people">
                    {holders.length === 0 ? (
                      <span className="club-pos__people-empty">Open for appointment</span>
                    ) : (
                      holders.map((holder, index) => (
                        <span key={`${position.id}-${holder.studentId || index}`} className="club-pos__person">
                          <i aria-hidden>{initials(holder.studentName)}</i>
                          {holder.studentName}
                        </span>
                      ))
                    )}
                  </div>

                  <Can permission="positions.create">
                    <div className="club-pos__card-footer">
                      <button
                        type="button"
                        className="club-link-btn"
                        onClick={() => deletePosition(position.id)}
                      >
                        Remove
                      </button>
                    </div>
                  </Can>
                </article>
              );
            })}
          </div>
        )}
      </section>

      <section className="club-pos__section">
        <div className="club-pos__section-label">
          <h2>Applications</h2>
          <span>{openRequests.length}</span>
        </div>

        {openRequests.length === 0 ? (
          <div className="club-pos__empty">
            <p>No pending applications</p>
            <span>Student requests will appear here for recommend or appoint.</span>
          </div>
        ) : (
          <div className="club-pos__list club-pos__list--stack">
            {openRequests.map((request) => (
              <article key={request.id} className="club-pos__app">
                <div className="club-pos__app-main">
                  <div className="club-pos__mark club-pos__mark--soft" aria-hidden>
                    {initials(request.studentName)}
                  </div>
                  <div>
                    <div className="club-pos__title-row">
                      <h3>{request.studentName || 'Student'}</h3>
                      <StatusBadge status={request.status} />
                    </div>
                    <p className="club-pos__meta">
                      {posTitle(request.positionId)} · {clubName(request.clubId)}
                    </p>
                    {request.note ? <p className="club-pos__note">{request.note}</p> : null}
                  </div>
                </div>
                <div className="club-pos__actions">
                  {request.status === 'Pending' ? (
                    <Can permission="positions.recommend">
                      <button
                        type="button"
                        className="fc-btn fc-btn-outline fc-btn-sm"
                        onClick={() => reviewPositionRequest(request.id, 'recommend')}
                      >
                        Recommend
                      </button>
                    </Can>
                  ) : null}
                  <Can permission="positions.assign">
                    <button
                      type="button"
                      className="fc-btn fc-btn-primary fc-btn-sm"
                      onClick={() => reviewPositionRequest(request.id, 'assign')}
                    >
                      Appoint
                    </button>
                  </Can>
                  <Can permission="positions.assign">
                    <button
                      type="button"
                      className="club-link-btn"
                      onClick={() => reviewPositionRequest(request.id, 'reject')}
                    >
                      Decline
                    </button>
                  </Can>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>
    </div>
  );
};

export default PositionsStaffPage;
