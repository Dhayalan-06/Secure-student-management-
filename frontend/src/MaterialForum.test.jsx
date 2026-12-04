import { render, screen, waitFor } from '@testing-library/react';
import MaterialForum from './MaterialForum';
import { api } from './services/api';
import { choose, optionLabels } from './testSelect.js';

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
  choose(await screen.findByLabelText('Department'), '6');
  choose(screen.getByLabelText('Semester'), '2');

  await waitFor(() => expect(api.get).toHaveBeenCalledWith('/materials/subjects',
    expect.objectContaining({ params: { departmentId: '6', semester: '2' } })));
  await waitFor(() => expect(optionLabels(screen.getByLabelText('Subject'))).toContain('CS101 — Algorithms'));
  expect(screen.queryByRole('button', { name: /add note/i })).not.toBeInTheDocument();
});
