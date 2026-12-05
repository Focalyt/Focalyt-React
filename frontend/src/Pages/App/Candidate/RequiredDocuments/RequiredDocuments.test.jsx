import React from 'react';
import axios from 'axios';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import RequiredDocuments from './RequiredDocuments';

jest.mock('axios', () => ({ get: jest.fn(), post: jest.fn() }));

beforeEach(() => jest.clearAllMocks());

const identity = {
  _id: 'identity',
  Name: 'Aadhaar Front',
  uploads: [{ status: 'Verified', fileUrl: 'https://example.com/identity.pdf', uploadedAt: '2025-02-12' }],
};
const certificate = { _id: 'certificate', Name: '10th Certificate', uploads: [] };

function renderUploader() {
  return render(
    <MemoryRouter initialEntries={['/candidate/reqDocs/robotics']}
      future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <Routes><Route path="/candidate/reqDocs/:courseId" element={<RequiredDocuments />} /></Routes>
    </MemoryRouter>
  );
}

test('shows uploaded status, view, replacement and existing history', async () => {
  axios.get.mockResolvedValue({ data: { mergedDocs: [identity, certificate] } });
  renderUploader();
  const table = await screen.findByRole('table', { name: 'Required documents' });

  expect(table).toBeVisible();
  expect(screen.getByRole('columnheader', { name: 'Required Document' })).toBeVisible();
  expect(screen.getByRole('rowheader', { name: 'Aadhaar Front' })).toBeVisible();
  expect(screen.getByText('2 Documents Total')).toBeVisible();
  expect(screen.getByRole('progressbar', { name: 'Documents completed' })).toHaveAttribute('value', '1');
  expect(screen.getByText('50%')).toBeVisible();
  expect(screen.getByRole('link', { name: 'View Aadhaar Front' })).toHaveAttribute('href', 'https://example.com/identity.pdf');
  expect(screen.getByRole('button', { name: 'Replace' })).toBeEnabled();
  fireEvent.click(screen.getByRole('button', { name: 'View All Documents' }));
  expect(screen.getByRole('link', { name: 'View file for Aadhaar Front' })).toHaveAttribute('href', 'https://example.com/identity.pdf');
});

test.each(['Submit', 'Submit Documents'])('%s saves the file and keeps Submit Documents available', async action => {
  const completed = { ...certificate, uploads: [{ fileUrl: 'https://example.com/certificate.pdf', status: 'Pending' }] };
  axios.get.mockResolvedValueOnce({ data: { mergedDocs: [identity, certificate] } })
    .mockResolvedValueOnce({ data: { mergedDocs: [identity, completed] } });
  let finish;
  axios.post.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  renderUploader();

  const picker = await screen.findByLabelText('Choose file for 10th Certificate');
  const file = new File(['certificate'], 'certificate.pdf', { type: 'application/pdf' });
  fireEvent.change(picker, { target: { files: [file] } });
  expect(screen.getByText('Ready to submit')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: action, exact: true }));

  const [url, form, options] = axios.post.mock.calls[0];
  expect(url).toContain('/candidate/reqDocs/robotics');
  expect(form.get('file')).toBe(file);
  expect(form.get('docsId')).toBe('certificate');
  act(() => options.onUploadProgress({ loaded: 68, total: 100 }));
  expect(screen.getByRole('progressbar', { name: 'Uploading 10th Certificate' })).toHaveAttribute('value', '68');
  await act(async () => finish({ data: { status: true } }));
  expect(screen.getByText('100%')).toBeVisible();
  expect(screen.getByText('Pending')).toBeVisible();
  expect(screen.getByText('Awaiting verification')).toBeVisible();
  expect(screen.getByRole('button', { name: 'Submit Documents' })).toBeEnabled();
  fireEvent.click(screen.getByRole('button', { name: 'Submit Documents' }));
  expect(screen.getByText('Your uploaded documents are saved. Pending documents are awaiting verification.')).toBeVisible();
  expect(axios.post).toHaveBeenCalledTimes(1);
});
