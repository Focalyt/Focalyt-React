import React from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import axios from 'axios';
import CandidateDashboard from './CandidateDashboard';

jest.mock('axios', () => ({ get: jest.fn() }));
jest.mock('../../../../services/club/clubCmsApi', () => ({
  clubCmsApi: { bootstrap: () => Promise.resolve({ status: true, clubs: [] }) },
}));

const listing = (_id, title) => ({ _id, title });

function CurrentPath() {
  return <output aria-label="Current path">{useLocation().pathname}</output>;
}

test('View all opens the in-card jobs list and loads every page without leaving the dashboard', async () => {
  localStorage.setItem('token', 'test-token');
  let pageTwoAttempts = 0;
  axios.get.mockImplementation(url => {
    if (url.endsWith('searchjob?page=1')) return Promise.resolve({ data: {
      jobs: [listing('1', 'Assembly Operator'), listing('2', 'Machine Operator'), listing('3', 'Welder')], totalPages: 3,
    } });
    if (url.endsWith('searchjob?page=2')) {
      pageTwoAttempts += 1;
      if (pageTwoAttempts === 1) return Promise.reject(new Error('Temporary network error'));
      return Promise.resolve({ data: { jobs: [listing('4', 'Electrician'), listing('3', 'Welder')], totalPages: 3 } });
    }
    if (url.endsWith('searchjob?page=3')) return Promise.resolve({ data: { jobs: [listing('5', 'Service Technician')], totalPages: 3 } });
    return Promise.resolve({ data: {} });
  });

  try {
    render(
      <MemoryRouter initialEntries={['/candidate/dashboard']} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
        <CandidateDashboard />
        <CurrentPath />
      </MemoryRouter>,
    );
    expect(await screen.findByRole('link', { name: 'Assembly Operator' })).toBeVisible();
    expect(screen.queryByRole('link', { name: 'Welder' })).toBeNull();
    expect(pageTwoAttempts).toBe(0);

    fireEvent.click(screen.getByRole('button', { name: 'View all' }));
    const list = within(screen.getByRole('region', { name: 'Latest Job Opportunities' }));
    expect(list.getByRole('link', { name: 'Welder' })).toBeVisible();
    expect(screen.getByLabelText('Current path')).toHaveTextContent('/candidate/dashboard');
    fireEvent.click(await list.findByRole('button', { name: 'Retry' }));

    expect(await list.findByRole('link', { name: 'Service Technician' })).toHaveAttribute('href', '/candidate/job/5');
    expect(list.getAllByRole('link')).toHaveLength(5);
    fireEvent.click(screen.getByRole('button', { name: 'Show less' }));
    expect(screen.queryByRole('link', { name: 'Service Technician' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'View all' }));
    expect(screen.getByRole('link', { name: 'Service Technician' })).toBeVisible();
    expect(pageTwoAttempts).toBe(2);
  } finally {
    localStorage.removeItem('token');
  }
});
