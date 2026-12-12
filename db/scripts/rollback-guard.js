export async function verifyRollbackTarget(client) {
  const result = await client.query(`
    SELECT marker
    FROM library_meta.rollback_guard
  `);

  if (result.rows.length !== 1 || result.rows[0].marker !== 'disposable-bootstrap-test') {
    throw new Error('Database is not an approved rollback target');
  }
}
