import { describe, expect, it } from 'vitest';

import { parseMigrationCommand } from '../../../../db/scripts/migration-command.js';

describe('Migration command policy', () => {
  it.each(['check', 'up'])('accepts development command %s', (command) => {
    expect(parseMigrationCommand([command], 'development')).toBe(command);
  });

  it('accepts explicitly enabled and confirmed rollback', () => {
    expect(parseMigrationCommand(['down', '--confirm-rollback'], 'development', true)).toBe('down');
  });

  it('rejects rollback when disabled', () => {
    expect(() => parseMigrationCommand(['down', '--confirm-rollback'], 'development')).toThrow(
      'Migration rollback is disabled',
    );
  });

  it.each([
    [],
    ['down'],
    ['reset'],
    ['redo'],
    ['up', '2'],
    ['check', '--force'],
    ['down', '2'],
    ['down', '--confirm-rollback', '2'],
    ['down', '--force'],
    ['--confirm-rollback'],
    ['UP'],
  ])('rejects invalid command arguments %j', (...values) => {
    // Vitest passes array entries as individual arguments.
    expect(() => parseMigrationCommand(values, 'development', true)).toThrow(
      'Invalid migration command',
    );
  });

  it.each(['production', 'test', 'staging', '', undefined])(
    'rejects environment %s',
    (environment) => {
      expect(() => parseMigrationCommand(['up'], environment)).toThrow(
        'Migration commands are restricted to development',
      );
    },
  );

  it('rejects confirmed rollback in production', () => {
    expect(() => parseMigrationCommand(['down', '--confirm-rollback'], 'production', true)).toThrow(
      'Migration commands are restricted to development',
    );
  });

  it('rejects non-boolean rollback permission', () => {
    expect(() =>
      parseMigrationCommand(['down', '--confirm-rollback'], 'development', 'true'),
    ).toThrow('Migration rollback is disabled');
  });
});
