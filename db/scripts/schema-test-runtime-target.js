const PROJECT = 'xie-library-schema-test';
const CONTAINER = `${PROJECT}-postgres-1`;
const NETWORK = `${PROJECT}_database`;
const VOLUME = `${PROJECT}_postgres_data`;

const ID = /^[a-f0-9]{64}$/;

export function verifyRuntimeTarget(execute) {
  try {
    if (typeof execute !== 'function') {
      throw new Error();
    }

    function query(args, pinnedId = '') {
      const result = execute(args, pinnedId);

      if (
        !result ||
        result.status !== 0 ||
        result.error ||
        result.signal ||
        typeof result.stdout !== 'string'
      ) {
        throw new Error();
      }

      return result.stdout.replace(/\n+$/, '');
    }

    const containerId = query(['inspect', CONTAINER, '--format', '{{.Id}}']);

    if (!ID.test(containerId)) {
      throw new Error();
    }

    function inspect(format, expected) {
      if (query(['inspect', containerId, '--format', format], containerId) !== expected) {
        throw new Error();
      }
    }

    inspect('{{index .Config.Labels "com.docker.compose.project"}}', PROJECT);

    inspect(
      '{{range .Mounts}}{{if eq .Destination "/var/lib/postgresql/data"}}{{.Name}}{{end}}{{end}}',
      VOLUME,
    );

    inspect('{{.State.Running}}', 'true');
    inspect('{{.State.Health.Status}}', 'healthy');
    inspect('{{len .NetworkSettings.Networks}}', '1');

    if (
      query(['network', 'inspect', NETWORK, '--format', '{{.Internal}}'], containerId) !== 'true'
    ) {
      throw new Error();
    }

    if (
      query(
        [
          'network',
          'inspect',
          NETWORK,
          '--format',
          '{{range .Containers}}{{println .Name}}{{end}}',
        ],
        containerId,
      ) !== CONTAINER
    ) {
      throw new Error();
    }

    if (query(['port', containerId], containerId) !== '') {
      throw new Error();
    }

    if (query(['inspect', CONTAINER, '--format', '{{.Id}}'], containerId) !== containerId) {
      throw new Error();
    }

    return Object.freeze({
      containerId,
      container: CONTAINER,
      project: PROJECT,
      network: NETWORK,
      volume: VOLUME,
    });
  } catch {
    throw new Error('Isolated schema-test target verification failed');
  }
}
