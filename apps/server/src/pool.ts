import pg from "pg";

/**
 * The server's connections, to the database the standard PG* variables name. An idle connection
 * that breaks (PostgreSQL restarts, the network drops) is logged and replaced at the next
 * request; unheard, its error would stop the server.
 */
export function createPool(): pg.Pool {
  // No JIT: compiling a plan costs the editor's requests more than it saves (an area's meshes,
  // 1.5 s with it, 0.9 s without); it pays only for long analytical queries, which EPSq leaves
  // to other clients.
  const pool = new pg.Pool({ options: "-c jit=off" });
  pool.on("error", (error) => console.error(`a database connection was lost: ${error.message}`));
  return pool;
}
