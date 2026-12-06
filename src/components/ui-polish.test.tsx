import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type { PlanSummaryDto, UserDto } from '../../shared/calendar';
import { AuthModal } from './AuthModal';
import { ProfilePlans } from './ProfilePlans';

const user: UserDto = {
  id: 'user-1',
  email: 'planner@example.com',
  name: 'Alex Planner',
  avatarUrl: null,
  hasGoogle: false,
  lastViewedPlanId: null,
  createdAt: '2026-01-01T00:00:00.000Z',
};

const plan2026: PlanSummaryDto = {
  id: 'plan-2026',
  year: 2026,
  entryCount: 3,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-06-01T12:00:00.000Z',
};

describe('ProfilePlans onboarding guard', () => {
  it('shows Continue setup prompt and preserves Sign out when plans is empty', () => {
    const html = renderToStaticMarkup(
      <ProfilePlans
        user={user}
        plans={[]}
        activePlanId={null}
        eligibleYears={[2026, 2027]}
        onOpenPlan={vi.fn()}
        onCreatePlan={vi.fn(async () => {})}
        onDeletePlan={vi.fn(async () => {})}
        onLogout={vi.fn(async () => {})}
        onBackToCalendar={vi.fn()}
      />,
    );

    expect(html).toContain('Sign out');
    expect(html).toContain('Continue setup');
    expect(html).toContain('profile-setup-prompt');
    expect(html).toContain(
      'Finish setup to create your first annual plan or carry over any calendar entries saved in this browser.',
    );
    expect(html).toContain('class="save-button"');
    expect(html).not.toContain('Back to calendar');
    expect(html).not.toContain('Start another annual plan');
  });

  it('preserves Back to calendar, plan rows, and Start another annual plan when plans exist', () => {
    const html = renderToStaticMarkup(
      <ProfilePlans
        user={{ ...user, lastViewedPlanId: 'plan-2026' }}
        plans={[plan2026]}
        activePlanId="plan-2026"
        eligibleYears={[2026, 2027]}
        onOpenPlan={vi.fn()}
        onCreatePlan={vi.fn(async () => {})}
        onDeletePlan={vi.fn(async () => {})}
        onLogout={vi.fn(async () => {})}
        onBackToCalendar={vi.fn()}
      />,
    );

    expect(html).toContain('Back to calendar');
    expect(html).toContain('2026');
    expect(html).toContain('Currently active');
    expect(html).toContain('Start another annual plan');
    expect(html).toContain('Start next year (2027)');
    expect(html).not.toContain('profile-setup-prompt');
  });
});

describe('AuthModal unavailable providers state', () => {
  it('renders auth-unavailable message and Continue without signing in button when no providers are enabled', () => {
    const html = renderToStaticMarkup(
      <AuthModal
        open={false}
        authProviders={{ google: false, magicLink: false }}
        onClose={vi.fn()}
      />,
    );

    expect(html).toContain('class="auth-unavailable"');
    expect(html).toContain(
      'Sign in isn’t enabled on this server yet. You can keep planning right here — your calendar is saved locally in this browser.',
    );
    expect(html).toContain('class="secondary-button auth-continue-button"');
    expect(html).toContain('Continue without signing in');
  });
});
