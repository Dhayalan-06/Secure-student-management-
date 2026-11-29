import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import MaterialForum from './MaterialForum';
import { api } from './services/api';

jest.mock('./services/api', () => ({ api: { get: jest.fn() } }));

beforeEach(() => {
  jest.clearAllMocks();
});

test('staff can choose a department and load its semester subjects without edit controls', async () => {
  api.get.mockImplementation((url) => {
    if (url === '/materials/departments') return Promise.resolve({ data: [{ id: 6, name: 'CSE' }] });
    if (url === '/materials/subjects') return Promise.resolve({ data: [{ id: 9, code: 'CS101', name: 'Algorithms' }] });
    return Promise.resolve({ data: [] });
  });

  render(<MaterialForum isAdmin={false} isStudent={false} students={[]} activeTab="notes" onSwitchTab={() => {}} />);
  fireEvent.change(await screen.findByLabelText('Department'), { target: { value: '6' } });
  fireEvent.change(screen.getByLabelText('Semester'), { target: { value: '2' } });

  await waitFor(() => expect(api.get).toHaveBeenCalledWith('/materials/subjects',
    expect.objectContaining({ params: { departmentId: '6', semester: '2' } })));
  expect(await screen.findByRole('option', { name: 'CS101 — Algorithms' })).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /add note/i })).not.toBeInTheDocument();
});
