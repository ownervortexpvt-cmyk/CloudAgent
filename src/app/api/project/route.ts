/**
 * Compatibility alias for POST/GET /api/project (singular).
 *
 * Phones that still run a cached older build post here; without the alias the
 * request lands on the API catch-all and the user sees
 * "API endpoint not found: POST /api/project". Same handlers as /api/projects.
 */
export { GET, POST } from '../projects/route'
