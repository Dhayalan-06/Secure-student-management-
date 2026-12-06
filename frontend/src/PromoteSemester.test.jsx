import { fireEvent, render, screen } from '@testing-library/react';
import PromoteSemester from './PromoteSemester';
import { api } from './services/api';
import { choose } from './testSelect.js';

jest.mock('./services/api', () => ({ api: { get: jest.fn(), post: jest.fn() } }));

beforeEach(() => { api.get.mockReset(); api.post.mockReset(); });

const preview = (overrides = {}) => ({
  departmentId: 5, fromSemester: 6, toSemester: 7, final: false, count: 2, lastPromotion: null,
  students: [{ id: 1, name: 'A', releasedUpTo: 6 }, { id: 2, name: 'B', releasedUpTo: 5 }],
  ...overrides,
});

test('a head promotes their class after confirming; no department is sent', async () => {
  api.get.mockResolvedValue({ data: preview() });
  api.post.mockResolvedValue({ data: { promoted: 2, fromSemester: 6, toSemester: 7 } });
  render(<PromoteSemester isAdmin={false} />);
  expect(screen.queryByLabelText('Department')).not.toBeInTheDocument();
  choose(screen.getByLabelText('Current semester'), '6');
  expect(await screen.findByText(/will move from semester 6 to semester 7/)).toBeInTheDocument();
  expect(screen.getByText(/1 of them have no released results/)).toBeInTheDocument();
  expect(api.get).toHaveBeenCalledWith('/students/promotion', expect.objectContaining({ params: { semester: '6', departmentId: undefined } }));
  const button = screen.getByRole('button', { name: 'Promote 2 to semester 7' });
  expect(button).toBeDisabled();
  fireEvent.click(screen.getByLabelText(/semester 6 has ended/));
  fireEvent.click(button);
  expect(await screen.findByText('2 students were moved from semester 6 to semester 7.')).toBeInTheDocument();
  expect(api.post).toHaveBeenCalledWith('/students/promotion', { semester: 6 });
});

test('semester 8 cannot be promoted', async () => {
  api.get.mockResolvedValue({ data: preview({ fromSemester: 8, toSemester: null, final: true }) });
  render(<PromoteSemester isAdmin={false} />);
  choose(screen.getByLabelText('Current semester'), '8');
  expect(await screen.findByText(/final semester/)).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /Promote/ })).not.toBeInTheDocument();
});
