const ROLLBACK_CONFIRMATION = '--confirm-rollback';

export function parseMigrationCommand(args, environment, allowRollback = false) {
  if (environment !== 'development') {
    throw new Error('Migration commands are restricted to development');
  }

  if (args.length === 1 && (args[0] === 'check' || args[0] === 'up')) {
    return args[0];
  }

  if (args.length === 2 && args[0] === 'down' && args[1] === ROLLBACK_CONFIRMATION) {
    if (allowRollback !== true) {
      throw new Error('Migration rollback is disabled');
    }

    return 'down';
  }

  throw new Error('Invalid migration command');
}
