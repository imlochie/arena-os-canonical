// Only retry a confirmed, freshly logged local bind failure. Never retry a
// database integrity, migration, permission-to-data, or unknown startup error.
export class LoopbackBindFailure extends Error {
  constructor(message) {
    super(message);
    this.name = "LoopbackBindFailure";
  }
}

export function isConfirmedLoopbackBindFailure(freshLog, pidFileAbsent) {
  return pidFileAbsent === true
    && /could not bind IPv4 address "127\.0\.0\.1": (?:Permission denied|Address already in use)/i.test(freshLog)
    && /FATAL:\s+could not create any TCP\/IP sockets/i.test(freshLog);
}

/** Reserving an ephemeral port and releasing it before PostgreSQL binds is
 * inherently racy. An exited PostgreSQL with no pid file and an explicit
 * loopback bind error may try a new port against the SAME data directory.
 * Keep the candidate visible to normal shutdown handling on any other error. */
export async function startDatabaseOnAvailablePort({ pickPort, create, onCandidate, onRetry }) {
  for (let i=0;i<3;i++) {
    const port=await pickPort();
    const database=create(port);
    onCandidate(database);
    try {
      await database.start();
      return {database, port};
    } catch (error) {
      if (!(error instanceof LoopbackBindFailure) || i===2) throw error;
      onRetry(port,error);
    }
  }
  throw new Error("Unreachable database startup loop");
}
