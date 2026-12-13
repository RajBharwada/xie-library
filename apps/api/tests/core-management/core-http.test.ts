import Fastify from 'fastify';

import type { FastifyInstance } from 'fastify';

import type { LibrarySettings, StaffProfile, StaffRole } from '@xie-library/shared';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { registerAuthentication } from '../../src/middleware/authentication.js';

import { registerErrorHandler } from '../../src/middleware/error-handler.js';

import { registerSecurity } from '../../src/middleware/security.js';

import { generateToken, hashToken } from '../../src/auth/crypto/tokens.js';

import type { StaffAuthenticationService } from '../../src/auth/services/staff-authentication.service.js';

import type { AuthContext } from '../../src/auth/types/context.js';

import { peopleRoutes } from '../../src/routes/people.js';
import { reportingRoutes } from '../../src/routes/reporting.js';
import { settingsRoutes } from '../../src/routes/settings.js';

const roles = ['faculty', 'librarian', 'admin'] as const;

const tokens = {
  faculty: generateToken(),
  librarian: generateToken(),
  admin: generateToken(),
};

const reportingQuery = 'from=2026-12-01&to=2026-12-13';

const reportingPaths = [
  `/api/visits?${reportingQuery}`,
  `/api/people/001/visits?${reportingQuery}`,
  ...[
    'summary',
    'daily',
    'department',
    'division',
    'hourly',
    'duration',
    'duration-distribution',
    'top-visitors',
  ].map((path) => `/api/analytics/${path}?${reportingQuery}`),
];

const staffPaths = ['/api/people/search?q=Student', '/api/people/001', ...reportingPaths];

const settings: LibrarySettings = {
  scanMode: 'entry_only',
  duplicateWindowEntryOnlySeconds: 600,
  duplicateWindowEntryExitSeconds: 60,
  closeTime: '16:30',
};

function staff(role: StaffRole): StaffProfile {
  return {
    id: '12345678-1234-4234-8234-123456789abc',
    xieId: 'TEST-STAFF-001',
    fullName: 'Synthetic Staff',
    email: 'staff@xavier.ac.in',
    role,
  };
}

function staffHeaders(role: StaffRole) {
  return {
    cookie: `xie_session=${tokens[role]}`,
  };
}

function dependencies() {
  return {
    directory: {
      search: vi.fn().mockResolvedValue({
        people: [],
        nextCursor: null,
      }),
      getProfile: vi.fn().mockResolvedValue({
        person: {
          xieId: '001',
          fullName: 'Synthetic Student',
          personType: 'student',
          department: 'Computer Engineering',
          year: 1,
          division: 'A',
          isActive: true,
          designation: null,
        },
      }),
    },

    visits: {
      list: vi.fn().mockResolvedValue({
        visits: [],
        nextCursor: null,
      }),
      listForPerson: vi.fn().mockResolvedValue({
        visits: [],
        nextCursor: null,
      }),
    },

    analytics: {
      summary: vi.fn().mockResolvedValue({
        totalVisits: 0,
        uniqueVisitors: 0,
        studentVisits: 0,
        facultyVisits: 0,
        averageDurationMinutes: null,
      }),

      daily: vi.fn().mockResolvedValue({
        daily: [],
      }),

      department: vi.fn().mockResolvedValue({
        departments: [],
      }),

      division: vi.fn().mockResolvedValue({
        divisions: [],
      }),

      hourly: vi.fn().mockResolvedValue({
        hours: Array.from({ length: 24 }, (_, hour) => ({
          hour,
          totalVisits: 0,
          uniqueVisitors: 0,
          studentVisits: 0,
          facultyVisits: 0,
        })),
      }),

      duration: vi.fn().mockResolvedValue({
        totalVisits: 0,
        entryOnlyVisits: 0,
        completedVisits: 0,
        openVisits: 0,
        autoClosedVisits: 0,
        averageDurationMinutes: null,
        minimumDurationMinutes: null,
        maximumDurationMinutes: null,
      }),

      durationDistribution: vi.fn().mockResolvedValue({
        totalVisits: 0,
        entryOnlyVisits: 0,
        completedVisits: 0,
        openVisits: 0,
        autoClosedVisits: 0,
        averageDurationMinutes: null,
        minimumDurationMinutes: null,
        maximumDurationMinutes: null,
        distribution: [
          'under_15',
          '15_to_30',
          '30_to_60',
          '60_to_120',
          '120_to_240',
          '240_plus',
        ].map((bucket) => ({
          bucket,
          visitCount: 0,
        })),
      }),

      topVisitors: vi.fn().mockResolvedValue({
        visitors: [],
      }),
    },

    settings: {
      read: vi.fn().mockResolvedValue(settings),
    },
  };
}

describe('Core management HTTP acceptance', () => {
  let app: FastifyInstance;
  let deps: ReturnType<typeof dependencies>;

  const authenticate = vi.fn<StaffAuthenticationService['authenticate']>();

  const kioskContext: AuthContext = {
    kind: 'kiosk',
    deviceId: '12345678-1234-4234-8234-123456789abc',
    deviceName: 'Synthetic Kiosk',
  };

  function expectNoBusinessCalls() {
    for (const group of Object.values(deps)) {
      for (const operation of Object.values(group)) {
        expect(operation).not.toHaveBeenCalled();
      }
    }
  }

  beforeEach(async () => {
    deps = dependencies();

    authenticate.mockReset();

    authenticate.mockImplementation(async (token) => {
      const role = roles.find((candidate) => tokens[candidate] === token);

      if (role === undefined) {
        return null;
      }

      return {
        staff: staff(role),
        sessionIdHash: hashToken(token),
      };
    });

    app = Fastify({
      logger: false,
      trustProxy: false,
    });

    registerErrorHandler(app);

    await registerSecurity(app);

    await registerAuthentication(
      app,
      {
        staffAuthentication: { authenticate },
      },
      'route',
    );

    // Test-only principal injection.
    // Real kiosk credential authentication is covered separately.
    app.addHook('onRequest', async (request) => {
      if (request.headers['x-test-kiosk'] === 'true') {
        request.auth = kioskContext;
      }
    });

    await app.register(peopleRoutes, {
      prefix: '/api/people',
      directory: deps.directory,
    });

    await app.register(reportingRoutes, {
      prefix: '/api',
      visits: deps.visits,
      analytics: deps.analytics,
    });

    await app.register(settingsRoutes, {
      prefix: '/api',
      settings: deps.settings,
    });

    await app.ready();
  });

  afterEach(async () => {
    await app.close();
  });

  it.each([...staffPaths, '/api/admin/settings', '/api/kiosk/settings'])(
    'rejects anonymous access to %s',
    async (url) => {
      const response = await app.inject({
        method: 'GET',
        url,
      });

      expect(response.statusCode).toBe(401);

      expectNoBusinessCalls();
    },
  );

  it.each(roles.flatMap((role) => staffPaths.map((url) => ({ role, url }))))(
    'allows $role to access $url',
    async ({ role, url }) => {
      const response = await app.inject({
        method: 'GET',
        url,
        headers: staffHeaders(role),
      });

      expect(response.statusCode).toBe(200);

      expect(response.headers['cache-control']).toBe('no-store');

      expect(response.headers.pragma).toBe('no-cache');

      expect(authenticate).toHaveBeenCalledExactlyOnceWith(tokens[role]);

      expect(response.body).not.toContain(tokens[role]);
    },
  );

  it.each(staffPaths)('rejects kiosk principal on %s', async (url) => {
    const response = await app.inject({
      method: 'GET',
      url,
      headers: {
        'x-test-kiosk': 'true',
      },
    });

    expect(response.statusCode).toBe(403);

    expectNoBusinessCalls();
  });

  it.each(staffPaths)('does not treat bearer credentials as staff on %s', async (url) => {
    const response = await app.inject({
      method: 'GET',
      url,
      headers: {
        authorization: `Bearer ${tokens.admin}`,
      },
    });

    expect(response.statusCode).toBe(401);

    expect(authenticate).not.toHaveBeenCalled();

    expectNoBusinessCalls();
  });

  it.each(['faculty', 'librarian'] as const)(
    'rejects %s access to admin settings',
    async (role) => {
      const response = await app.inject({
        method: 'GET',
        url: '/api/admin/settings',
        headers: staffHeaders(role),
      });

      expect(response.statusCode).toBe(403);

      expectNoBusinessCalls();
    },
  );

  it('returns settings to an administrator', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/api/admin/settings',
      headers: staffHeaders('admin'),
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual(settings);

    expect(deps.settings.read).toHaveBeenCalledTimes(1);
  });

  it('returns settings to an authenticated kiosk principal', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/api/kiosk/settings',
      headers: {
        'x-test-kiosk': 'true',
      },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual(settings);

    expect(deps.settings.read).toHaveBeenCalledTimes(1);
    expect(authenticate).not.toHaveBeenCalled();
  });

  it.each(roles)('does not accept %s staff cookies on kiosk settings', async (role) => {
    const response = await app.inject({
      method: 'GET',
      url: '/api/kiosk/settings',
      headers: staffHeaders(role),
    });

    expect(response.statusCode).toBe(401);

    expect(authenticate).not.toHaveBeenCalled();

    expectNoBusinessCalls();
  });

  it('rejects kiosk access to admin settings', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/api/admin/settings',
      headers: {
        'x-test-kiosk': 'true',
      },
    });

    expect(response.statusCode).toBe(403);

    expectNoBusinessCalls();
  });

  it('does not expose an unapproved settings mutation', async () => {
    const response = await app.inject({
      method: 'PUT',
      url: '/api/admin/settings',
      headers: staffHeaders('admin'),
      payload: settings,
    });

    expect(response.statusCode).toBe(404);

    expectNoBusinessCalls();
  });

  it('forwards people search parameters', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/api/people/search?q=Student&limit=5',
      headers: staffHeaders('faculty'),
    });

    expect(response.statusCode).toBe(200);

    expect(deps.directory.search).toHaveBeenCalledExactlyOnceWith({
      q: 'Student',
      limit: '5',
    });

    expect(deps.directory.getProfile).not.toHaveBeenCalled();
  });

  it('preserves leading-zero person identifiers', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/api/people/000123',
      headers: staffHeaders('faculty'),
    });

    expect(response.statusCode).toBe(200);

    expect(deps.directory.getProfile).toHaveBeenCalledExactlyOnceWith({
      xieId: '000123',
    });
  });

  it('forwards visit history filters', async () => {
    const response = await app.inject({
      method: 'GET',
      url: `/api/visits?${reportingQuery}` + '&personType=student&year=2&limit=10',
      headers: staffHeaders('librarian'),
    });

    expect(response.statusCode).toBe(200);

    expect(deps.visits.list).toHaveBeenCalledExactlyOnceWith({
      from: '2026-12-01',
      to: '2026-12-13',
      personType: 'student',
      year: '2',
      limit: '10',
    });
  });

  it('forwards person-specific visit history', async () => {
    const response = await app.inject({
      method: 'GET',
      url: `/api/people/000123/visits?${reportingQuery}`,
      headers: staffHeaders('faculty'),
    });

    expect(response.statusCode).toBe(200);

    expect(deps.visits.listForPerson).toHaveBeenCalledExactlyOnceWith(
      { xieId: '000123' },
      {
        from: '2026-12-01',
        to: '2026-12-13',
      },
    );
  });

  it.each([
    ['summary', 'summary'],
    ['daily', 'daily'],
    ['department', 'department'],
    ['division', 'division'],
    ['hourly', 'hourly'],
    ['duration', 'duration'],
    ['duration-distribution', 'durationDistribution'],
    ['top-visitors', 'topVisitors'],
  ] as const)('dispatches analytics %s to %s', async (path, operation) => {
    const response = await app.inject({
      method: 'GET',
      url: `/api/analytics/${path}?${reportingQuery}`,
      headers: staffHeaders('faculty'),
    });

    expect(response.statusCode).toBe(200);

    expect(deps.analytics[operation]).toHaveBeenCalledExactlyOnceWith({
      from: '2026-12-01',
      to: '2026-12-13',
    });

    for (const [name, handler] of Object.entries(deps.analytics)) {
      if (name !== operation) {
        expect(handler).not.toHaveBeenCalled();
      }
    }
  });

  it('rejects an unknown staff session', async () => {
    const response = await app.inject({
      method: 'GET',
      url: staffPaths[0],
      headers: {
        cookie: `xie_session=${generateToken()}`,
      },
    });

    expect(response.statusCode).toBe(401);

    expectNoBusinessCalls();
  });

  it('does not retain staff identity between requests', async () => {
    const url = '/api/people/search?q=Student';

    const authenticated = await app.inject({
      method: 'GET',
      url,
      headers: staffHeaders('admin'),
    });

    const anonymous = await app.inject({
      method: 'GET',
      url,
    });

    expect(authenticated.statusCode).toBe(200);
    expect(anonymous.statusCode).toBe(401);

    expect(deps.directory.search).toHaveBeenCalledTimes(1);
  });

  it('does not expose authentication persistence failures', async () => {
    authenticate.mockRejectedValueOnce(new Error('SYNTHETIC_PRIVATE_AUTH_ERROR'));

    const response = await app.inject({
      method: 'GET',
      url: '/api/people/search?q=Student',
      headers: staffHeaders('admin'),
    });

    expect(response.statusCode).toBeGreaterThanOrEqual(500);

    expect(response.body).not.toContain('SYNTHETIC_PRIVATE_AUTH_ERROR');

    expectNoBusinessCalls();
  });

  it('does not expose reporting persistence failures', async () => {
    deps.visits.list.mockRejectedValueOnce(new Error('SYNTHETIC_PRIVATE_DATABASE_ERROR'));

    const response = await app.inject({
      method: 'GET',
      url: `/api/visits?${reportingQuery}`,
      headers: staffHeaders('faculty'),
    });

    expect(response.statusCode).toBeGreaterThanOrEqual(500);

    expect(response.body).not.toContain('SYNTHETIC_PRIVATE_DATABASE_ERROR');
  });

  it('rejects invalid stored settings', async () => {
    deps.settings.read.mockResolvedValueOnce({
      ...settings,
      closeTime: '99:99',
    });

    const response = await app.inject({
      method: 'GET',
      url: '/api/admin/settings',
      headers: staffHeaders('admin'),
    });

    expect(response.statusCode).not.toBe(200);

    expect(response.body).not.toContain('SYNTHETIC_PRIVATE_DATABASE_ERROR');
  });
});
