const BASE_ENVIRONMENT = Object.freeze({
  PATH: '/usr/bin:/bin',
  LANG: 'C',
  LC_ALL: 'C',
  TZ: 'UTC',
});

const DOCKER_HOST = 'unix:///var/run/docker.sock';

export function validateRuntimeDatabaseUrl(value) {
  try {
    if (
      typeof value !== 'string' ||
      Array.from(value).some((character) => {
        const code = character.codePointAt(0);
        return (
          (code >= 0 && code <= 32) ||
          code === 127 ||
          code === 160 ||
          code === 5760 ||
          (code >= 8192 && code <= 8202) ||
          (code >= 8232 && code <= 8233) ||
          code === 8239 ||
          code === 8287 ||
          code === 12288 ||
          code === 65279
        );
      }) ||
      !/^postgres(?:ql)?:\/\/library_app:[a-f0-9]{64}@postgres(?::5432)?\/xie_library$/.test(value)
    ) {
      throw new Error();
    }

    const url = new URL(value);

    if (
      !['postgres:', 'postgresql:'].includes(url.protocol) ||
      url.username !== 'library_app' ||
      !/^[a-f0-9]{64}$/.test(url.password) ||
      url.hostname !== 'postgres' ||
      !['', '5432'].includes(url.port) ||
      url.pathname !== '/xie_library' ||
      url.search ||
      url.hash
    ) {
      throw new Error();
    }

    return value;
  } catch {
    throw new Error('Invalid isolated runtime database configuration');
  }
}

export function createRuntimeHostEnvironment() {
  return Object.freeze({
    ...BASE_ENVIRONMENT,
  });
}

export function createRuntimeDockerEnvironment(databaseUrl) {
  const environment = {
    ...BASE_ENVIRONMENT,
    DOCKER_HOST,
  };

  if (databaseUrl !== undefined) {
    environment.DATABASE_URL = validateRuntimeDatabaseUrl(databaseUrl);
  }

  return Object.freeze(environment);
}
