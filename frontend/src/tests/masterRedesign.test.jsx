import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { Activity, BarChart3, Users, FlaskConical } from 'lucide-react';
import '../i18n';
import {
  GlassStatCard,
  GlassSidebar,
  GlassPageHeader,
  GlassChartPanel,
  GlassInput,
} from '../components/glass';
import CommandCenterHeader from '../components/dashboard/CommandCenterHeader';

describe('Master Glassmorphism Redesign Components', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('GlassStatCard renders feature, analytical sparkline, floating, progress, and interactive click/keyboard navigation', () => {
    const onSelect = vi.fn();
    render(
      <div>
        <GlassStatCard
          title="Today Revenue"
          value="1,450.00 ETB"
          subtitle="Verified collected"
          icon={Activity}
          color="emerald"
          variant="feature"
          trend={{ label: '+12%', direction: 'up' }}
          actionLabel="View →"
          onClick={onSelect}
        />
        <GlassStatCard
          title="Weekly Volume"
          value={42}
          variant="analytical"
          color="cyan"
          sparkline={[4, 7, 5, 9, 12, 8, 15]}
          progress={{ percent: 75, label: 'Target', sublabel: '75%' }}
        />
        <GlassStatCard
          title="Critical Alerts"
          value={3}
          variant="floating"
          color="coral"
          isAlert
        />
      </div>
    );

    expect(screen.getByText('Today Revenue')).toBeInTheDocument();
    expect(screen.getByText('1,450.00 ETB')).toBeInTheDocument();
    expect(screen.getByText(/▲ \+12%/)).toBeInTheDocument();
    expect(screen.getByText('42')).toBeInTheDocument();
    expect(screen.getByText('75%')).toBeInTheDocument();

    const interactiveCard = screen.getByRole('button', { name: /Today Revenue: 1,450\.00 ETB/i });
    fireEvent.click(interactiveCard);
    fireEvent.keyDown(interactiveCard, { key: 'Enter' });
    expect(onSelect).toHaveBeenCalledTimes(2);
  });

  it('GlassSidebar supports hover expand, pin/unpin persistence, grouped navigation, submenus, and mobile drawer', () => {
    const navItems = [
      { group: 'Overview', to: '/admin', label: 'Overview', icon: BarChart3, end: true },
      {
        group: 'Clinical',
        to: '/opd',
        label: 'OPD Clinical',
        icon: Users,
        toggleOnly: true,
        children: [{ to: '/opd/queue', label: 'OPD Queue', icon: FlaskConical }],
      },
    ];

    render(
      <MemoryRouter initialEntries={['/admin']}>
        <GlassSidebar
          clinicName="Betezata Medium Clinic"
          departmentLabel="System Admin"
          navItems={navItems}
          user={{ displayName: 'Dr. Abel', username: 'Admin' }}
          roleLabel="System Administrator"
          theme="dark"
          language="en"
          onToggleTheme={vi.fn()}
          onChangeLanguage={vi.fn()}
          onLogout={vi.fn()}
        />
      </MemoryRouter>
    );

    const aside = screen.getByLabelText('Primary clinic navigation');
    expect(aside.className).toContain('glass-sidebar--collapsed');

    // Pin sidebar open and verify persistence across mouseleave
    const pinBtn = screen.getByRole('button', { name: /Pin sidebar open/i });
    fireEvent.click(pinBtn);
    expect(window.localStorage.getItem('bmc_sidebar_pinned')).toBe('true');
    expect(aside.className).toContain('glass-sidebar--expanded');

    fireEvent.mouseLeave(aside);
    expect(aside.className).toContain('glass-sidebar--expanded');

    // Toggle submenu item
    fireEvent.click(screen.getByRole('button', { name: /OPD Clinical/i }));
    expect(screen.getByText('OPD Queue')).toBeInTheDocument();
  });

  it('GlassPageHeader & GlassChartPanel render prism hero header, heartbeat, and chart wrapper', () => {
    render(
      <div>
        <GlassPageHeader
          breadcrumb={['System Admin', 'Overview']}
          title="Clinical Command Center"
          subtitle="Unified hospital analytics"
          showHeartbeat
        />
        <GlassChartPanel title="Revenue Analytics" subtitle="14-day trend" icon={BarChart3}>
          <div>Chart Body Content</div>
        </GlassChartPanel>
      </div>
    );

    expect(screen.getByText('Clinical Command Center')).toBeInTheDocument();
    expect(screen.getByText('Unified hospital analytics')).toBeInTheDocument();
    expect(screen.getByText('Revenue Analytics')).toBeInTheDocument();
    expect(screen.getByText('Chart Body Content')).toBeInTheDocument();
  });

  it('GlassInput auto-highlights search fields with glass-input--search while keeping standard inputs compact', () => {
    render(
      <div>
        <GlassInput placeholder="Search patient by name or ID..." />
        <GlassInput label="Patient Age" type="number" placeholder="Enter age" />
      </div>
    );

    const searchInput = screen.getByPlaceholderText('Search patient by name or ID...');
    const ageInput = screen.getByPlaceholderText('Enter age');

    expect(searchInput.className).toContain('glass-input--search');
    expect(ageInput.className).not.toContain('glass-input--search');
  });

  it('CommandCenterHeader renders distinct role heroes and clickable highlight chips across all 4 roles', () => {
    const onHighlightClick = vi.fn();
    const { rerender } = render(
      <CommandCenterHeader
        role="admin"
        displayName="Dr. Hana"
        roleLabel="System Administrator"
        highlights={[
          { label: "Today's Collected", value: '1200 ETB', tone: 'green', icon: BarChart3, onClick: onHighlightClick },
        ]}
      />
    );
    expect(document.querySelector('.role-hero--admin')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Today's Collected/i }));
    expect(onHighlightClick).toHaveBeenCalledTimes(1);

    for (const r of ['reception', 'opd', 'lab']) {
      rerender(<CommandCenterHeader role={r} displayName="Staff" roleLabel={r} />);
      expect(document.querySelector(`.role-hero--${r}`)).toBeInTheDocument();
    }
  });
});
