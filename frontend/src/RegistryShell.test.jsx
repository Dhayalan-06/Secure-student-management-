import { render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import RegistryShell from './RegistryShell';

jest.mock('./ThemeSwitch', () => ({ ThemeSwitch: () => null }));

const PAGES = [
  { id: 'home', path: '/home', label: 'Home', icon: null },
  {
    id: 'materials',
    label: 'Material Forum',
    icon: null,
    children: [
      { id: 'notes', path: '/notes', label: 'Course Notes' },
      { id: 'pyq', path: '/pyq', label: 'PYQ & Model Papers' },
    ],
  },
];

const USER = { role: 'ADMIN' };

function renderShell(activePage = PAGES[0]) {
  return render(
    <MemoryRouter>
      <RegistryShell pages={PAGES} activePage={activePage} user={USER}
        name="Admin" isDark={false} onTheme={() => {}} onLogout={() => {}}>
        <div />
      </RegistryShell>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  // Reset matchMedia to desktop (> 760px) so groups start collapsed
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    value: jest.fn().mockImplementation((query) => ({
      matches: false, // desktop — not mobile
      media: query,
      addEventListener: jest.fn(),
      removeEventListener: jest.fn(),
    })),
  });
});

test('group starts collapsed when no child is active', () => {
  renderShell(PAGES[0]); // active page is Home, not a child
  const toggle = screen.getByRole('button', { name: /material forum/i });
  expect(toggle).toHaveAttribute('aria-expanded', 'false');
  const children = screen.getByText('Course Notes').closest('[aria-hidden]');
  expect(children).toHaveAttribute('aria-hidden', 'true');
});

test('group auto-expands when active page is a child', () => {
  renderShell(PAGES[1].children[0]); // active = Course Notes
  const toggle = screen.getByRole('button', { name: /material forum/i });
  expect(toggle).toHaveAttribute('aria-expanded', 'true');
  // The children container should have aria-hidden=false when expanded
  const childrenDiv = toggle.parentElement.querySelector('.registry-nav-children');
  expect(childrenDiv).toHaveAttribute('aria-hidden', 'false');
});

test('clicking toggle expands then collapses the group', () => {
  renderShell(PAGES[0]);
  const toggle = screen.getByRole('button', { name: /material forum/i });
  expect(toggle).toHaveAttribute('aria-expanded', 'false');

  fireEvent.click(toggle);
  expect(toggle).toHaveAttribute('aria-expanded', 'true');
  const toggle2 = screen.getByRole('button', { name: /material forum/i });
  expect(toggle2.parentElement.querySelector('.registry-nav-children')).toHaveAttribute('aria-hidden', 'false');

  fireEvent.click(toggle);
  expect(toggle).toHaveAttribute('aria-expanded', 'false');
  const toggle3 = screen.getByRole('button', { name: /material forum/i });
  expect(toggle3.parentElement.querySelector('.registry-nav-children')).toHaveAttribute('aria-hidden', 'true');
});

test('collapsed children have tabIndex -1 so keyboard skips them', () => {
  renderShell(PAGES[0]);
  // Children are inside aria-hidden container — must pass hidden:true to find them
  const link = screen.getByRole('link', { name: /course notes/i, hidden: true });
  expect(link).toHaveAttribute('tabindex', '-1');
});

test('expanded children have no tabIndex override', () => {
  renderShell(PAGES[0]);
  fireEvent.click(screen.getByRole('button', { name: /material forum/i }));
  const link = screen.getByRole('link', { name: /course notes/i });
  expect(link).not.toHaveAttribute('tabindex', '-1');
});

it('labels the student register "My profile" for a student, whatever the role casing', () => {
  const students = { id: 'students', path: '/students', label: 'Student register', icon: null };
  render(
    <MemoryRouter>
      <RegistryShell pages={[students]} activePage={students} user={{ role: 'student' }}
        name="Rajesh" isDark={false} onTheme={() => {}} onLogout={() => {}}>
        <div />
      </RegistryShell>
    </MemoryRouter>,
  );
  expect(screen.getByRole('link', { name: 'My profile' })).toHaveAttribute('href', '/students');
  expect(screen.queryByText('Student register')).not.toBeInTheDocument();
});
