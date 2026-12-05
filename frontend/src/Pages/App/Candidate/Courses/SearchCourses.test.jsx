import React from 'react';
import axios from 'axios';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import AppliedCourses from './AppliedCourses';
import EnrolledCourses from '../EnrolledCourses/EnrolledCourses';
import PaymentDetails from '../PaymentsDetails/PaymentDetails';
import SearchCourses from './SearchCourses';

jest.mock('axios', () => ({ get: jest.fn() }));

test('renders reference-style course fields and keeps course actions linked to the record', async () => {
  axios.get.mockResolvedValue({ data: { courses: [{
    _id: 'yoga-id',
    name: 'Yoga Wellness Trainer',
    courseType: 'coursejob',
    sectors: [{ _id: 'health', name: 'healthcare' }],
    courseFeeType: 'Free',
    trainingMode: 'Offline',
    qualification: '12th Pass',
    duration: '2 Months',
    lastDateForApply: '2026-12-20',
  }] } });
  const share = jest.fn().mockResolvedValue(undefined);
  Object.defineProperty(navigator, 'share', { configurable: true, value: share });

  try {
    render(<MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}><SearchCourses /></MemoryRouter>);
    const heading = await screen.findByRole('heading', { name: 'Yoga Wellness Trainer' });
    const article = heading.closest('article');
    const card = within(article);

    expect(article.querySelector('img')).toHaveAttribute('src', '/Assets/course-yoga-wellness.jpg');
    expect(card.getByText('Course + Jobs')).toBeVisible();
    expect(card.getByText('12th Pass')).toBeVisible();
    expect(card.getByText('Offline course')).toBeVisible();
    expect(card.getByText('Not announced')).toBeVisible();
    expect(card.getByText('Apply by 20 Dec 2026')).toBeVisible();
    expect(card.getByRole('link', { name: 'View Detail' })).toHaveAttribute('href', '/candidate/course/yoga-id');
    expect(card.getByRole('link', { name: 'Apply' })).toHaveAttribute('href', '/candidate/course/yoga-id?apply=1');

    fireEvent.click(card.getByRole('button', { name: 'Share' }));
    expect(share).toHaveBeenCalledWith(expect.objectContaining({ url: expect.stringContaining('/coursedetails/yoga-id') }));
  } finally {
    delete navigator.share;
  }
});

test('applied course cards show application details and link to the existing document uploader', async () => {
  axios.get.mockResolvedValue({ data: { courses: [
    {
      _id: 'application-1',
      registrationFee: 'Paid',
      _course: {
        _id: 'software-course',
        name: 'Junior Software Developer',
        courseLevel: 'Certificate',
        certifyingAgency: 'TNSDC',
        cutPrice: 'Free',
        lastDateForApply: '2025-12-09',
      },
    },
    { _id: 'deleted-application', _course: null },
  ] } });
  render(<MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}><AppliedCourses /></MemoryRouter>);

  const available = within((await screen.findByRole('heading', { name: 'Junior Software Developer' })).closest('article'));
  expect(available.getByText('TNSDC')).toBeVisible();
  expect(available.getByText('Paid')).toBeVisible();
  expect(available.getByRole('link', { name: 'View Detail' })).toHaveAttribute('href', '/candidate/course/software-course');
  expect(available.getByRole('link', { name: 'Upload Documents' })).toHaveAttribute('href', '/candidate/reqDocs/software-course');
  const unavailable = within(screen.getByRole('heading', { name: 'Course unavailable' }).closest('article'));
  expect(unavailable.queryByRole('link', { name: 'Upload Documents' })).toBeNull();
});

test('enrolled course cards retain batch, course, and document links', async () => {
  axios.get.mockResolvedValue({ data: { status: true, data: { courses: [{
    _id: 'enrolled-1',
    _course: { _id: 'robotics', name: 'Robotics Applications' },
    batch: { name: 'Batch A' },
    _center: { name: 'Training Centre' },
  }] } } });
  render(<MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}><EnrolledCourses /></MemoryRouter>);

  const card = within((await screen.findByRole('heading', { name: 'Robotics Applications' })).closest('article'));
  expect(card.getByText('Batch A')).toBeVisible();
  expect(card.getByText('Training Centre')).toBeVisible();
  expect(card.getByRole('link', { name: 'View Course' })).toHaveAttribute('href', '/candidate/enrolledCourses/robotics');
  expect(card.getByRole('link', { name: 'Upload Documents' })).toHaveAttribute('href', '/candidate/reqDocs/robotics');
});

test('pending fees shows unpaid charges across pages and links to course registration', async () => {
  axios.get.mockResolvedValueOnce({ data: { totalPages: 2, courses: [
    { _id: 'paid', registrationFee: 'Paid', _course: { _id: 'paid-course', name: 'Paid course', registrationCharges: '500' } },
    { _id: 'free', registrationFee: 'Unpaid', _course: { _id: 'free-course', name: 'Free course', registrationCharges: '0' } },
  ] } }).mockResolvedValueOnce({ data: { courses: [
    { _id: 'pending', registrationFee: 'Unpaid', _course: { _id: 'pending-course', name: 'Pending course', registrationCharges: '1,500' } },
  ] } });
  render(<MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}><PaymentDetails /></MemoryRouter>);

  const card = within((await screen.findByRole('heading', { name: 'Pending course' })).closest('article'));
  expect(card.getByText('₹ 1,500')).toBeVisible();
  expect(card.getByRole('link', { name: 'Complete Registration' })).toHaveAttribute('href', '/candidate/course/pending-course');
  expect(screen.queryByRole('heading', { name: 'Paid course' })).toBeNull();
  expect(screen.queryByRole('heading', { name: 'Free course' })).toBeNull();
});
