import React from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import axios from 'axios';
import AppliedJobs from './CandidateAppliesJobs';

jest.mock('axios', () => ({ get: jest.fn() }));

const customThumbnail = 'https://media.example.com/operator.jpg';
const jobVideo = 'https://media.example.com/operator.mp4';

test('applied job cards use vacancy media and keep the application document actions', async () => {
  axios.get.mockResolvedValueOnce({ data: { jobs: [{
    _id: 'application-1',
    vacancy: {
      _id: 'job-1', title: 'Assembly Operator', jobVideoThumbnail: customThumbnail, jobVideo,
      isContact: true, phoneNumberof: '1234567890',
      docsRequired: [{ _id: 'doc-1', Name: 'Certificate', mandatory: true }, { _id: 'doc-2', name: 'Photo' }],
    },
    _company: { name: 'Dixon Technology' },
    city: [{ name: 'Chennai' }],
    state: [{ name: 'Tamil Nadu' }],
    qualifications: [{ name: '10th' }],
    documents: [{ key: 'doc-1', fileUrl: 'https://media.example.com/certificate.pdf' }],
  }] } });

  render(<MemoryRouter><AppliedJobs /></MemoryRouter>);
  const card = within(await screen.findByRole('article'));
  expect(card.getByRole('heading', { name: 'Assembly Operator' })).toBeVisible();
  expect(card.getByText('Dixon Technology')).toBeVisible();
  expect(card.getByText('Chennai, Tamil Nadu')).toBeVisible();
  expect(card.getByText('10th')).toBeVisible();
  expect(card.getByText('Applied')).toBeVisible();
  expect(card.getByRole('link', { name: 'View Detail' })).toHaveAttribute('href', '/candidate/job/job-1');
  expect(card.getByRole('link', { name: 'Upload Documents' })).toHaveAttribute('href', '/candidate/jobDocs/job-1');
  expect(card.getByRole('link', { name: 'Call' })).toHaveAttribute('href', 'tel:1234567890');
  fireEvent.click(card.getByText('Documents Required'));
  expect(card.getByText('1/2 uploaded')).toBeVisible();
  expect(card.getByText('Pending')).toBeVisible();
  expect(card.getByRole('link', { name: 'Preview' })).toHaveAttribute('href', 'https://media.example.com/certificate.pdf');

  const play = card.getByRole('button', { name: 'Play video for Assembly Operator' });
  expect(play.querySelector('img')).toHaveAttribute('src', customThumbnail);
  fireEvent.error(play.querySelector('img'));
  expect(play.querySelector('img')).toHaveAttribute('src', '/Assets/public_assets/images/newjoblisting/course_img.jpg');
  fireEvent.click(play);
  const dialog = screen.getByRole('dialog', { name: 'Job video' });
  expect(dialog.querySelector('video')).toHaveAttribute('src', jobVideo);
  fireEvent.click(within(dialog).getByRole('button', { name: 'Close dialog' }));
  expect(screen.queryByRole('dialog')).toBeNull();
});

test('pagination requests the next page and shows the default thumbnail for a job without media', async () => {
  axios.get.mockResolvedValueOnce({ data: { jobs: [{ vacancy: { _id: 'job-1', title: 'Assembly Operator' } }], totalPages: 2 } });
  axios.get.mockResolvedValueOnce({ data: { jobs: [{ vacancy: { _id: 'job-2', title: 'SMT Operator' } }], totalPages: 2 } });

  render(<MemoryRouter><AppliedJobs /></MemoryRouter>);
  fireEvent.click(await screen.findByRole('button', { name: '2' }));
  expect(await screen.findByRole('heading', { name: 'SMT Operator' })).toBeVisible();
  expect(axios.get).toHaveBeenLastCalledWith(expect.stringContaining('/candidate/appliedJobs'), expect.objectContaining({ params: { page: 2 } }));
  const card = screen.getByRole('article');
  expect(card.querySelector('.candidate-listing-thumb img')).toHaveAttribute('src', '/Assets/public_assets/images/newjoblisting/course_img.jpg');
  expect(within(card).queryByRole('link', { name: 'Upload Documents' })).toBeNull();
});
